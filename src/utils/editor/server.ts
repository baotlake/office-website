import { converter } from "./x2t";
import { getExportFonts } from "./fonts";
import { MockSocket } from "./socket";
import {
  User,
  Participant,
  AscSaveTypes,
  ServerOptions,
  DocumentType,
  AvsFileType,
} from "./types";
import {
  getDocumentType,
  getFileExt,
  getFileNameFromUrl,
  normalizeFileType,
} from "./utils";
import { allPlugins, featuredPlugins, getPluginsData } from "./plugins";
import { countZipEntries, type ImageExportFormat } from "./image-export";
import { handleLocalFontRequest } from "./local-fonts";

const blankDocumentFiles: Partial<Record<DocumentType, string>> = {
  [DocumentType.Word]: "/blank/docx-v1.bin",
  [DocumentType.Cell]: "/blank/xlsx-v1.bin",
  [DocumentType.Slide]: "/blank/pptx-v1.bin",
  [DocumentType.Pdf]: "/blank/pdf-v1.bin",
};

function mergeBuffers(buffers: Uint8Array[]) {
  const totalLength = buffers.reduce((acc, buffer) => acc + buffer.length, 0);
  const mergedBuffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const buffer of buffers) {
    mergedBuffer.set(buffer, offset);
    offset += buffer.length;
  }
  return mergedBuffer;
}

function startsWithText(data: Uint8Array, text: string) {
  return (
    data.length >= text.length &&
    [...text].every((char, i) => data[i] === char.charCodeAt(0))
  );
}

function isPdfData(data: Uint8Array) {
  return startsWithText(data, "%PDF-");
}

/** Editor.bin starts with the document type: DOCY, XLSY or PPTY */
function isEditorBin(data: Uint8Array) {
  return ["DOCY", "XLSY", "PPTY"].some((magic) => startsWithText(data, magic));
}

const BLOB_PREFIX_UTF16 = [..."blob:"].flatMap((char) => [char.charCodeAt(0), 0]);

/**
 * The editor draws images from the URLs it was given, which are blob: URLs
 * that x2t cannot read. In the renderer stream each one is a UTF-16LE string
 * after its int32 byte length; swap it for the media path x2t can find.
 */
function replaceBlobUrls(stream: Uint8Array, paths: Map<string, string>) {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const parts: Uint8Array[] = [];
  let copied = 0;
  for (let i = 4; i + BLOB_PREFIX_UTF16.length <= stream.length; i++) {
    if (!BLOB_PREFIX_UTF16.every((byte, j) => stream[i + j] === byte)) continue;
    const length = view.getInt32(i - 4, true);
    if (length <= 0 || length % 2 || i + length > stream.length) continue;
    let url = "";
    for (let k = 0; k < length; k += 2) {
      url += String.fromCharCode(stream[i + k]! | (stream[i + k + 1]! << 8));
    }
    const path = paths.get(url);
    if (!path) continue;

    const replacement = new Uint8Array(4 + path.length * 2);
    const replacementView = new DataView(replacement.buffer);
    replacementView.setInt32(0, path.length * 2, true);
    for (let k = 0; k < path.length; k++) {
      replacementView.setUint16(4 + k * 2, path.charCodeAt(k), true);
    }
    parts.push(stream.subarray(copied, i - 4), replacement);
    copied = i + length;
    i = copied - 1;
  }
  if (!parts.length) return stream;
  return mergeBuffers([...parts, stream.subarray(copied)]);
}

function randomId() {
  return Math.random().toString(36).substring(2, 9);
}

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "image/x-icon": "ico",
};

/** Downloads an image the editor asked the server to fetch (data:, blob: or http(s) URL). */
async function fetchImage(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0]!.trim();
  const fromUrl = /\.(png|jpe?g|gif|bmp|svg|webp|tiff?)(?:[?#]|$)/i.exec(url)?.[1];
  const ext = IMAGE_EXT[type] || fromUrl?.toLowerCase().replace("jpeg", "jpg") || "png";
  return { data: new Uint8Array(await res.arrayBuffer()), ext };
}

function getUrl(data: Uint8Array, type?: string) {
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], {
    type: type || "application/octet-stream",
  });
  return URL.createObjectURL(blob);
}

export class EditorServer {
  private id = "";
  private socket: MockSocket | null = null;
  private sessionId: string = "session-id";
  private user: User = {
    id: "uid",
    name: "Me",
  };
  private client = {
    buildVersion: "9.3.0",
    buildNumber: 8,
  };
  private participants: Participant[] = [];
  private syncChangesIndex = 0;
  private loadPromise: Promise<void> | null = null;
  private openVersion = 0;

  private file: File | null = null;
  private fileType: string = "docx";
  private title: string = "";
  private fsMap: Map<string, Uint8Array> = new Map();
  private urlsMap: Map<string, string> = new Map();

  private downloadId: string = "";
  private downloadParts: Uint8Array[] = [];

  private options: ServerOptions = {};

  constructor(options: ServerOptions = {}) {
    this.options = options;
    this.send = this.send.bind(this);
    this.handleConnect = this.handleConnect.bind(this);
    this.handleMessage = this.handleMessage.bind(this);
  }

  private beginOpen(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const version = ++this.openVersion;
    return () => {
      signal?.throwIfAborted();
      if (version !== this.openVersion) {
        throw new DOMException("A newer document is being opened", "AbortError");
      }
    };
  }

  async open(
    file: File,
    {
      fileType, fileName, signal,
    }: { fileType?: string; fileName?: string; signal?: AbortSignal } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || file.name;
    const resolvedFileType = fileType || getFileExt(file.name) || "docx";
    const documentType = getDocumentType(resolvedFileType);
    const id = randomId();
    const buffer = await file.arrayBuffer();
    assertCurrent();

    // Cancellable callers commit the session only after reading and conversion
    // finish. Leaving the launch page therefore preserves the previous session.
    const prepared = signal
      ? await this.prepareDocument(buffer, resolvedFileType, assertCurrent)
      : null;
    assertCurrent();
    this.fileType = resolvedFileType;
    this.id = id;
    this.file = file;
    this.title = title;
    if (prepared) {
      this.replaceDocumentData(prepared);
      this.loadPromise = null;
    } else {
      this.loadPromise = this.loadDocument(buffer, resolvedFileType, assertCurrent);
    }

    return {
      id: this.id,
      documentType,
    };
  }

  async openNew(
    fileType = "docx",
    { signal }: { signal?: AbortSignal } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const documentType = getDocumentType(fileType);

    const blankFile = blankDocumentFiles[documentType];
    if (!blankFile) {
      throw new Error(`Cannot create a blank ${documentType} document`);
    }
    const response = await fetch(blankFile, { signal });
    if (!response.ok) {
      throw new Error(`Failed to load blank ${fileType} document`);
    }
    const binData = new Uint8Array(await response.arrayBuffer());
    assertCurrent();

    this.fileType = fileType;
    // TODO: should generate new id?
    this.id = this.id || randomId();
    this.title = "New Document";
    this.file = null;
    this.loadPromise = null;
    this.replaceDocumentData({ output: binData, media: {} });

    return {
      id: this.id,
      documentType: documentType,
    };
  }

  async openUrl(
    url: string,
    {
      fileType,
      fileName,
      signal,
      loader = (url: string) => fetch(url, { signal }).then((res) => res.arrayBuffer()),
    }: {
      fileType?: string;
      fileName?: string;
      signal?: AbortSignal;
      loader?: (url: string) => Promise<ArrayBuffer>;
    } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || getFileNameFromUrl(url) || "Document";
    this.fileType =
      normalizeFileType(fileType) || normalizeFileType(getFileExt(title)) || "docx";
    const documentType = getDocumentType(this.fileType);
    this.id = randomId();
    this.title = title;
    this.loadPromise = this.loadDocument(() => loader(url), this.fileType, assertCurrent);

    return {
      id: this.id,
      documentType,
    };
  }

  getDocument() {
    if (!this.id) {
      throw new Error("Document is not initialized");
    }

    return {
      fileType: this.fileType,
      key: this.id,
      title: this.title,
      url: "/" + this.id,
    };
  }

  hasDocument() {
    return Boolean(this.id);
  }

  getUser() {
    const name = this.options.getState?.().name.trim();
    return {
      ...this.user,
      name: name || "Me",
    };
  }

  private loadDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    const loading = this.prepareDocument(buffer, fileType, assertCurrent).then((data) => {
      assertCurrent();
      this.replaceDocumentData(data);
    });
    // Keep the rejection observable by the editor's auth handler, without an
    // unhandled rejection if this load is superseded before an editor connects.
    void loading.catch(() => {});
    return loading;
  }

  private async prepareDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    if (typeof buffer == "function") {
      buffer = await buffer();
    }
    assertCurrent();

    let output: Uint8Array | null = null;
    let media: { [key: string]: Uint8Array } = {};

    if (fileType == "pdf") {
      output = new Uint8Array(buffer);
    } else {
      const result = await converter.convert({
        data: buffer,
        fileFrom: "doc." + fileType,
        fileTo: "Editor.bin",
      });
      output = result.output;
      media = result.media;
    }
    assertCurrent();

    if (!output) {
      throw new Error("Failed to convert file");
    }

    return { output, media };
  }

  private replaceDocumentData({ output, media }: {
    output: Uint8Array;
    media: Record<string, Uint8Array>;
  }) {
    this.urlsMap.forEach((url) => URL.revokeObjectURL(url));
    this.urlsMap.clear();
    this.fsMap.clear();
    this.fsMap.set("Editor.bin", output);
    this.urlsMap.set("Editor.bin", getUrl(output));
    for (const name in media) {
      this.addMedia(name, media[name]);
    }
  }

  /** Set by the editor patch right before an image download (sent as PDF). */
  private pendingImageExport: ImageExportFormat | null = null;

  expectImageExport(format: ImageExportFormat) {
    this.pendingImageExport = format;
  }

  /** Rasterizes a PDF with x2t: one image for a single page, else a zip. */
  private async pdfToImages(pdf: Uint8Array, { format, ext }: ImageExportFormat) {
    const convert = (fileTo: string, formatTo: number, first: boolean) =>
      converter.convert({
        data: pdf.slice().buffer,
        fileFrom: "from.pdf",
        fileTo,
        formatTo,
        thumbnail: { format, aspect: 2, first },
      });
    const zip = (await convert("doc.zip", AvsFileType.AVS_FILE_IMAGE, false)).output;
    if (!zip || !countZipEntries(zip)) return null;
    if (countZipEntries(zip) > 1) return { output: zip, ext: "zip" };
    const single = {
      png: AvsFileType.AVS_FILE_IMAGE_PNG,
      jpg: AvsFileType.AVS_FILE_IMAGE_JPG,
      bmp: AvsFileType.AVS_FILE_IMAGE_BMP,
      gif: AvsFileType.AVS_FILE_IMAGE_GIF,
    }[ext];
    const image = (await convert("doc." + ext, single, true)).output;
    return image?.length ? { output: image, ext } : { output: zip, ext: "zip" };
  }

  private async handleImageUrls(urls: string[]) {
    const stamp = Date.now();
    const results = await Promise.all(
      urls.map(async (url, i) => {
        try {
          const { data, ext } = await fetchImage(url);
          const name = `img_${stamp}_${i}.${ext}`;
          return { path: "media/" + name, url: this.addMedia(name, data) };
        } catch (error) {
          // Typically a cross-origin URL without CORS headers.
          console.warn("[server] could not fetch image", url.slice(0, 120), error);
          return { path: "error", url: "error" };
        }
      }),
    );
    this.send({
      type: "documentOpen",
      data: { type: "imgurls", status: "ok", data: { urls: results, error: 0 } },
    });
  }

  private addMedia(name: string, data: Uint8Array) {
    const pathname = "media/" + name;
    const url = getUrl(data);
    this.fsMap.set(pathname, data);
    this.urlsMap.set(pathname, url);
    return url;
  }

  setClient(info: Partial<typeof this.client>) {
    this.client = {
      ...this.client,
      ...info,
    };
  }

  handleConnect({ socket }: { socket: MockSocket }) {
    console.log("connect: ", socket);

    this.socket = socket;
    this.user = this.getUser();
    const { send, sessionId, client } = this;

    this.participants = [
      {
        connectionId: this.sessionId,
        encrypted: false,
        id: this.user.id,
        idOriginal: this.user.id,
        indexUser: 1,
        isCloseCoAuthoring: false,
        isLiveViewer: false,
        username: this.user.name,
        view: false,
      },
    ];

    socket.server.on("message", this.handleMessage);

    send({
      maxPayload: 100000000,
      pingInterval: 25000,
      pingTimeout: 20000,
      sid: sessionId,
      upgrades: [],
    });

    send({
      type: "license",
      license: {
        type: 3,
        buildNumber: client.buildNumber,
        buildVersion: client.buildVersion,
        light: false,
        mode: 0,
        rights: 1,
        protectionSupport: true,
        isAnonymousSupport: true,
        liveViewerSupport: true,
        branding: false,
        customization: true,
        advancedApi: false,
      },
    });
  }

  handleDisconnect({ socket }: { socket: MockSocket }) {
    console.log("disconnect: ", socket);
    this.socket = null;
  }

  send(...msg: unknown[]) {
    if (!this.socket) {
      console.error("Socket is not connected");
      return;
    }
    console.log("[ws] >> ", ...msg);
    this.socket.server.emit("message", ...msg);
  }

  async handleMessage(msg: Record<string, string>, ...args: unknown[]) {
    console.log("[ws] << ", msg, args);

    const { send, sessionId, participants, user, client } = this;
    const type =
      typeof msg === "object" && msg && "type" in msg ? msg.type : null;
    switch (type) {
      case "auth": {
        const changes: unknown[] = [];
        send({
          type: "authChanges",
          changes: changes,
        });
        send({
          type: "auth",
          result: 1,
          sessionId: sessionId,
          participants: participants,
          locks: [],
          //   changes: changes,
          //   changesIndex: 0,
          indexUser: 1,
          buildVersion: client.buildVersion || "9.3.0",
          buildNumber: client.buildNumber || 9,
          licenseType: 3,
          editorType: 2,
          mode: "edit",
          permissions: {
            comment: true,
            chat: true,
            download: true,
            edit: true,
            fillForms: false,
            modifyFilter: true,
            protect: true,
            print: true,
            review: false,
            copy: true,
          },
        });

        try {
          if (this.loadPromise) {
            await this.loadPromise;
          }
          send({
            type: "documentOpen",
            data: {
              type: "open",
              status: "ok",
              data: {
                ...Object.fromEntries(this.urlsMap),
              },
            },
          });
        } catch (err) {
          console.error(err);
          // TODO: send error message
          send({
            type: "documentOpen",
            data: {
              type: "open",
              status: "ok",
              data: {
                "Editor.bin": "",
              },
            },
          });
        }
        break;
      }
      case "openDocument": {
        // Editor asks the "server" to download external images (pasted HTML,
        // Api.CreateImage with a URL, …) and store them as document media.
        const message = (msg as unknown as { message?: { c?: string; data?: unknown } })
          .message;
        if (message?.c === "imgurls" && Array.isArray(message.data)) {
          void this.handleImageUrls(message.data as string[]);
        }
        break;
      }
      case "rpc": {
        const rpc = msg as unknown as {
          responseKey: number;
          data?: { type?: string; data?: string[] };
        };
        if (rpc.data?.type === "pathurls") {
          send({
            type: "rpc",
            responseKey: rpc.responseKey,
            data: {
              status: "ok",
              data: (rpc.data.data || []).map((path) => this.urlsMap.get(path) || path),
            },
          });
        }
        break;
      }
      case "isSaveLock":
        send({
          type: "saveLock",
          saveLock: false,
        });
        break;
      case "saveChanges":
        send({
          type: "unSaveLock",
          index: -1,
          syncChangesIndex: ++this.syncChangesIndex,
          time: +new Date(),
        });
        break;
      case "getLock":
        send({
          type: "getLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        send({
          type: "releaseLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        break;
    }
  }

  /**
   * The editor posts one of:
   * - a PDF, when the document is already one
   * - edits to an opened PDF (savefromorigin), applied to the original file
   * - Editor.bin, which x2t lays out itself
   * - a renderer stream of the laid-out pages, converted together with the
   *   document's Editor.bin
   */
  private async exportPdf(
    input: Uint8Array,
    { noBase64, fromOrigin }: { noBase64: boolean; fromOrigin: boolean },
  ): Promise<Uint8Array | null> {
    if (isPdfData(input)) return input;

    const media = Object.fromEntries(this.fsMap);
    // An opened PDF keeps the PDF itself as Editor.bin
    const original = this.fsMap.get("Editor.bin");
    let result;
    if (fromOrigin && original && isPdfData(original)) {
      // Same layout as DocumentServer: origin.pdf plus changes/changes0.json
      result = await converter.convert({
        data: original.slice().buffer,
        fileFrom: "origin.pdf",
        fileTo: "output.pdf",
        formatTo: AvsFileType.AVS_FILE_CROSSPLATFORM_PDF,
        media,
        fonts: await getExportFonts(input),
        noBase64,
        changes: input,
      });
    } else if (isEditorBin(input)) {
      result = await converter.convert({
        data: input.slice().buffer,
        fileFrom: "from.bin",
        fileTo: "doc.pdf",
        formatTo: AvsFileType.AVS_FILE_CROSSPLATFORM_PDF,
        media,
        fonts: await getExportFonts(input),
      });
    } else {
      const editorBin = this.fsMap.get("Editor.bin");
      if (!editorBin || !isEditorBin(editorBin)) {
        console.error("[server] PDF export is not supported for this document");
        return null;
      }
      const mediaPaths = new Map(
        [...this.urlsMap].map(([path, url]) => [url, path]),
      );
      result = await converter.convert({
        data: editorBin.slice().buffer,
        fileFrom: "output.bin",
        fileTo: "output.pdf",
        media,
        fonts: await getExportFonts(input),
        pdfBin: replaceBlobUrls(input, mediaPaths),
        noBase64,
      });
    }

    if (!result.output || !isPdfData(result.output)) {
      console.error("[server] x2t did not produce a PDF");
      return null;
    }
    return result.output;
  }

  async handleRequest(req: Request) {
    const u = new URL(req.url);

    // Device fonts and the font list thumbnails that include them
    const localFont = await handleLocalFontRequest(req);
    if (localFont) return localFont;

    const { id: key, send } = this;
    // console.log("[msg] server: ", u, key);

    if (u.pathname.endsWith("/downloadas/" + key)) {
      const cmd = JSON.parse(u.searchParams.get("cmd") || "{}");
      const buffer = await req.arrayBuffer();

      console.log("downloadAs -> ", cmd, buffer);

      // Saving an opened PDF yields a PDF, even when the editor names another
      // format (its Save button asks for docx)
      const isPdfSave = cmd.c === "savefromorigin" && cmd.format === "pdf";
      const fileTo = isPdfSave ? "doc.pdf" : "doc." + cmd.title.split(".").pop();
      const fileName = isPdfSave
        ? cmd.title.replace(/\.[^.]*$/, "") + ".pdf"
        : cmd.title;
      const formatTo = cmd.outputformat;

      const fromOrigin = cmd.c === "savefromorigin";
      // An image download that the editor patch turned into a PDF download
      const imageExport = fileTo.endsWith(".pdf") && !isPdfSave ? this.pendingImageExport : null;
      this.pendingImageExport = null;
      let downloadName = fileName;
      const download = async () => {
        const input = mergeBuffers(this.downloadParts);
        let output: Uint8Array | null;
        if (fileTo.endsWith(".pdf")) {
          output = await this.exportPdf(input, {
            // Missing means base64, as in older editors
            noBase64: cmd.nobase64 === true,
            fromOrigin,
          });
          if (output && imageExport) {
            const images = await this.pdfToImages(output, imageExport);
            output = images?.output ?? null;
            if (images) downloadName = fileName.replace(/\.[^.]*$/, "") + "." + images.ext;
          }
        } else {
          ({ output } = await converter.convert({
            data: input.buffer,
            fileFrom: cmd.format == "pdf" ? "from.pdf" : "from.bin",
            fileTo: fileTo,
            formatTo: formatTo,
            media: Object.fromEntries(this.fsMap),
          }));
        }
        if (!output) {
          console.error("Conversion failed");
          // TODO: error message
          return { status: "error" };
        }
        const blob = new Blob([new Uint8Array(output)]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = downloadName || "test.docx";
        a.click();
        URL.revokeObjectURL(url);

        return { status: "ok" };
      };

      let result = {
        status: "ok",
      };

      switch (cmd.savetype) {
        case AscSaveTypes.PartStart:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          break;
        case AscSaveTypes.Part:
          this.downloadParts.push(new Uint8Array(buffer));
          break;
        case AscSaveTypes.Complete:
          this.downloadParts.push(new Uint8Array(buffer));
          result = await download();
          this.downloadParts = [];
          break;
        case AscSaveTypes.CompleteAll:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          result = await download();
          this.downloadParts = [];
          break;
      }

      setTimeout(() => {
        send({
          type: "documentOpen",
          data: {
            // The editor only accepts a result whose type is the command it
            // sent: "save", or "savefromorigin" for an edited PDF
            type: cmd.c,
            status: result.status,
            data: "data:,",
            filetype: fileTo.split(".").pop(),
          },
        });
      }, 100);

      return Response.json({
        status: result.status,
        type: "save",
        data: this.downloadId,
      });
    }

    if (u.pathname.endsWith("/upload/" + key)) {
      const buffer = await req.arrayBuffer();
      const data = new Uint8Array(buffer);
      const filename = Date.now() + ".png";
      const pathname = "media/" + filename;
      const url = this.addMedia(filename, data);
      return Response.json({ [pathname]: url });
    }

    if (u.pathname.endsWith("/plugins.json")) {
      const state = this.options.getState?.();
      if (state?.plugins == "none") {
        return Response.json(getPluginsData([]));
      }
      if (state?.plugins == "all") {
        return Response.json(getPluginsData(allPlugins));
      }
      return Response.json(getPluginsData(featuredPlugins));
    }

    return null;
  }
}
