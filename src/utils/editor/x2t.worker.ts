/// <reference lib="webworker" />

import { AvsFileType, X2tConvertParams, X2tConvertResult } from "./types";

/**
 * X2T Converter Web Worker
 *
 * This worker handles CPU-intensive document conversion operations
 * off the main thread to prevent UI blocking.
 */

/**
 * Folder of the x2t build (x2t.js, x2t.wasm). Each editor version has its
 * own (versions.ts): the main thread sends it in an "init" message right
 * after creating the worker. Without one, the 9.3 build. A build folder is
 * never changed once deployed (immutable cache): a new build gets a new folder.
 */
let BASE_URL = self.location.origin + "/x2t-3/";

let _x2t: Module | null = null;
let initPromise: Promise<void> | null = null;

function getX2t() {
  if (!_x2t) {
    throw new Error("x2t module not found");
  }
  return _x2t;
}

/**
 * Initialize x2t module in Worker context
 */
async function initX2t(): Promise<void> {
  if (_x2t) return;
  // self.wasmBinaryFile = BASE_URL + "x2t.wasm";

  const scriptUrl = BASE_URL + "x2t.js";

  // fix .wasm loading
  Object.assign(self, {
    __filename: BASE_URL,
  });

  // x2t.wasm (6.9 MB) is downloaded without cookies, which puts it on a
  // connection of its own. On the site's connection the server sends it
  // before anything requested after it, so a page opened meanwhile waits for
  // it (measured on a slow link: 50 s for a page's script, 1 s without).
  // Where the files need cookies (a login in front of the site, a bot
  // check's clearance cookie), that request fails: it is made again as the
  // script made it.
  const siteFetch = self.fetch.bind(self);
  self.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!/\.wasm(\?|$)/.test(url)) return siteFetch(input, init);
    try {
      const response = await siteFetch(input, { ...init, credentials: "omit" });
      if (response.ok) return response;
    } catch {
      // Network error, or refused: tried again with cookies
    }
    return siteFetch(input, init);
  };

  // Load x2t script in Worker context
  importScripts(scriptUrl);

  _x2t = self.Module;
  const x2t = getX2t();

  // Wait for WASM runtime initialization
  await new Promise<void>((resolve) => {
    x2t.onRuntimeInitialized = () => resolve();
  });

  // Create working directories
  try {
    x2t.FS.mkdir("/working");
    x2t.FS.mkdir("/working/media");
    x2t.FS.mkdir("/working/fonts");
    x2t.FS.mkdir("/working/themes");
  } catch (err) {
    // Directories may already exist
    console.error("[x2t.worker] mkdir error:", err);
  }

  console.log("[x2t.worker] Initialized successfully");
}

/**
 * Ensure x2t is initialized before conversion
 */
async function ensureInit(): Promise<void> {
  if (!initPromise) {
    initPromise = initX2t();
  }
  return initPromise;
}

// Initialized on the "init" message (which says which build), or by the
// first conversion

/**
 * Clean up temporary files after conversion
 */
function cleanupFiles(files: string[]): void {
  const x2t = getX2t();
  for (const file of files) {
    try {
      x2t.FS.unlink(file);
    } catch (err) {
      console.error(err);
    }
  }
  cleanMedia();
}

function cleanMedia() {
  const x2t = getX2t();
  try {
    const mediaFiles = x2t.FS.readdir("/working/media/");
    for (const file of mediaFiles) {
      if (file !== "." && file !== "..") {
        x2t.FS.unlink("/working/media/" + file);
      }
    }
  } catch (err) {
    console.error(err);
  }
}

/**
 * Read media files from the working directory
 */
function readMedia(): { [key: string]: Uint8Array<ArrayBuffer> } {
  const x2t = getX2t();
  const media: { [key: string]: Uint8Array<ArrayBuffer> } = {};
  try {
    const files = x2t.FS.readdir("/working/media/");
    for (const file of files) {
      if (file !== "." && file !== "..") {
        const fileData = x2t.FS.readFile("/working/media/" + file, {
          encoding: "binary",
        });
        media[file] = fileData;
      }
    }
  } catch (e) {
    console.error(e);
  }
  return media;
}

const xmlPath = "/working/params.xml";
const fontDir = "/working/fonts/";
// x2t looks for the renderer stream next to the input file
const pdfBinPath = "/working/pdf.bin";
// Edits to apply with m_bFromChanges, where DocumentServer puts them
const changesDir = "/working/changes";
const changesPath = changesDir + "/changes0.json";

function removeFile(path: string) {
  const x2t = getX2t();
  try {
    if (x2t.FS.analyzePath(path).exists) x2t.FS.unlink(path);
  } catch (err) {
    console.error(err);
  }
}

/** Replace the font directory content with the given files */
function writeFonts(fonts?: { [key: string]: Uint8Array }) {
  const x2t = getX2t();
  for (const file of x2t.FS.readdir(fontDir)) {
    if (file !== "." && file !== "..") removeFile(fontDir + file);
  }
  for (const [name, data] of Object.entries(fonts ?? {})) {
    try {
      x2t.FS.writeFile(fontDir + name, data);
    } catch (err) {
      console.error(name, err);
    }
  }
}

function writeInputs({
  fileFrom,
  fileTo,
  formatFrom,
  formatTo,
  data,
  media,
  noBase64,
  changes,
  thumbnail,
}: X2tConvertParams) {
  const params = {
    m_sFileFrom: fileFrom,
    m_sThemeDir: "/working/themes",
    m_sFileTo: fileTo,
    m_nFormatFrom: formatFrom,
    m_nFormatTo: formatTo,
    m_bIsPDFA: formatTo === AvsFileType.AVS_FILE_CROSSPLATFORM_PDFA,
    m_bIsNoBase64: noBase64 ?? false,
    m_bFromChanges: Boolean(changes?.byteLength),
    m_sFontDir: fontDir,
  };

  let content = Object.entries(params)
    .filter(([, v]) => v)
    .reduce((a, [k, v]) => a + `<${k}>${v}</${k}>\n`, "");
  if (thumbnail) {
    // Same shape as DocumentServer's TaskQueueDataConvert.m_oThumbnail
    const t = Object.entries({ aspect: 2, first: true, ...thumbnail })
      .filter(([, v]) => v !== undefined)
      .reduce((a, [k, v]) => a + `<${k}>${v}</${k}>`, "");
    content += `<m_oThumbnail>${t}</m_oThumbnail>\n`;
  }

  const xml = `<?xml version="1.0" encoding="utf-8"?>
<TaskQueueDataConvert
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xmlns:xsd="http://www.w3.org/2001/XMLSchema"
>
${content}
</TaskQueueDataConvert>`;

  const x2t = getX2t();
  x2t.FS.writeFile(xmlPath, xml);
  if (data) {
    x2t.FS.writeFile(fileFrom, new Uint8Array(data));
  }

  if (media) {
    cleanMedia();
    for (const [key, value] of Object.entries(media)) {
      try {
        x2t.FS.writeFile("/working/" + key, value);
      } catch (err) {
        console.error(key, err);
      }
    }
  }
}

/**
 * Convert document from one format to another
 */
async function convert({
  data,
  fileFrom,
  fileTo,
  formatFrom,
  formatTo,
  media,
  fonts,
  pdfBin,
  noBase64,
  changes,
  thumbnail,
}: X2tConvertParams): Promise<X2tConvertResult> {
  const fromPath = "/working/" + fileFrom;
  const toPath = "/working/" + fileTo;
  const files = [fromPath, toPath, xmlPath];

  const x2t = getX2t();

  writeFonts(fonts);
  removeFile(pdfBinPath);
  if (pdfBin?.byteLength) {
    x2t.FS.writeFile(pdfBinPath, pdfBin);
  }
  removeFile(changesPath);
  if (changes?.byteLength) {
    if (!x2t.FS.analyzePath(changesDir).exists) x2t.FS.mkdir(changesDir);
    x2t.FS.writeFile(changesPath, changes);
  }

  writeInputs({
    fileFrom: fromPath,
    fileTo: toPath,
    formatFrom,
    formatTo,
    data,
    media,
    noBase64,
    changes,
    thumbnail,
  });

  if (
    fileFrom.endsWith(".doc") ||
    formatFrom == AvsFileType.AVS_FILE_DOCUMENT_DOC
  ) {
    const viaPath = fromPath + ".docx";
    writeInputs({
      fileFrom: fromPath,
      fileTo: viaPath,
      data: null,
    });
    x2t.ccall("main1", ["number"], ["string"], [xmlPath]);
    writeInputs({
      fileFrom: viaPath,
      fileTo: toPath,
      data: null,
    });
    files.push(viaPath);
  }

  if (
    fileFrom.endsWith(".csv") ||
    formatFrom == AvsFileType.AVS_FILE_SPREADSHEET_CSV
  ) {
    const viaPath = fromPath + ".xlsx";
    writeInputs({
      fileFrom: fromPath,
      fileTo: viaPath,
      data: null,
    });
    x2t.ccall("main1", ["number"], ["string"], [xmlPath]);
    writeInputs({
      fileFrom: viaPath,
      fileTo: toPath,
      data: null,
    });
    files.push(viaPath);
  }

  try {
    const pathInfo = x2t.FS.analyzePath(toPath);
    if (pathInfo.exists) {
      x2t.FS.unlink(toPath);
    }
  } catch {
    // The output file may not exist yet.
  }

  try {
    x2t.ccall("main1", ["number"], ["string"], [xmlPath]);
  } catch (e) {
    console.error("ccall", e);
  }

  // Read output file
  let output: Uint8Array<ArrayBuffer> | null = null;
  try {
    output = x2t.FS.readFile(toPath);
  } catch (e) {
    console.error(e);
  }

  // Fonts and pdf.bin are large; free them now rather than in the deferred
  // cleanup, which could run after the next conversion has written its own
  writeFonts();
  removeFile(pdfBinPath);
  removeFile(changesPath);

  // Read media files
  const outputMedia = readMedia();

  // Cleanup temporary files
  setTimeout(() => {
    cleanupFiles(files);
  });

  return { output, media: outputMedia };
}

// Message types
type WorkerMessage =
  | { id?: number; type: "convert"; payload: X2tConvertParams }
  | { id?: undefined; type: "init"; payload: { base: string } };

/**
 * Handle incoming messages from main thread
 */
self.onmessage = async (event: MessageEvent<WorkerMessage>) => {
  const { id, type, payload } = event.data;

  // Which x2t build, before anything else (no answer expected)
  if (type === "init") {
    const { base } = event.data.payload as { base: string };
    if (!initPromise && base) BASE_URL = new URL(base, self.location.origin).href;
    ensureInit().catch((err) => {
      console.error("[x2t.worker] Init failed:", err);
    });
    return;
  }

  try {
    switch (type) {
      case "convert": {
        // Ensure x2t is initialized before conversion
        await ensureInit();
        const result = await convert(payload);

        // Use Transferable objects for zero-copy transfer
        const transferables: Transferable[] = [];
        if (result.output) {
          transferables.push(result.output.buffer);
        }
        Object.values(result.media).forEach((m) =>
          transferables.push(m.buffer),
        );

        self.postMessage(
          { id, type: "convert:done", payload: result },
          { transfer: transferables },
        );
        break;
      }

      default:
        self.postMessage({
          id,
          type: "error",
          error: `Unknown message type: ${type}`,
        });
    }
  } catch (error) {
    self.postMessage({
      id,
      type: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

// Signal that worker is ready
self.postMessage({ type: "ready" });
