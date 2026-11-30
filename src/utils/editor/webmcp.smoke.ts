/**
 * Browser smoke test for the WebMCP layer against the real editor (sdkjs).
 * Run it after upgrading ONLYOFFICE, on a NEW document of each type:
 *
 *   /editor?new=docx  →  DevTools console:  await runOfficeSmoke()
 *   /editor?new=xlsx, /editor?new=pptx     (same)
 *
 * Dev-only: exposed by components/editor/page.tsx when import.meta.env.DEV.
 * It edits the open document and, with { exportFile: true } (default),
 * exports it once without downloading to check that inserted images and
 * video objects survive x2t.
 */
import { EditorBridge } from "./bridge";
import { createOfficeTools } from "./webmcp";
import { VIDEO_PLAYER_GUID } from "./plugins";
import { DocumentType } from "./types";

type Step = { step: string; ok: boolean; ms: number; detail?: string };

type SmokeOptions = {
  frame: HTMLIFrameElement;
  bridge: EditorBridge;
  documentType: DocumentType;
  exportFile?: boolean;
};

type EditorWindow = Window & {
  Asc?: {
    editor?: Record<string, unknown>;
    asc_CDownloadOptions?: new (type: number) => unknown;
    c_oAscFileType?: Record<string, number>;
  };
};

function sampleImage(color: string) {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 90;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 160, 90);
  return c.toDataURL("image/png");
}

/** Lists the entries of a zip and reads text entries (deflate via DecompressionStream). */
async function unzip(blob: Blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let end = buf.length - 22;
  while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Exported file is not a zip package");
  const files = new Map<string, { method: number; size: number; offset: number }>();
  let p = dv.getUint32(end + 16, true);
  for (let i = 0, n = dv.getUint16(end + 10, true); i < n; i++) {
    const nameLength = dv.getUint16(p + 28, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLength));
    files.set(name, { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), offset: dv.getUint32(p + 42, true) });
    p += 46 + nameLength + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  const read = async (name: string) => {
    const f = files.get(name);
    if (!f) return "";
    const start = f.offset + 30 + dv.getUint16(f.offset + 26, true) + dv.getUint16(f.offset + 28, true);
    const data = buf.subarray(start, start + f.size);
    if (f.method === 0) return new TextDecoder().decode(data);
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).text();
  };
  return { names: [...files.keys()], read };
}

/** Triggers "Download as" and captures the file instead of saving it. */
async function exportDocument(win: EditorWindow, type: DocumentType) {
  const Asc = win.Asc!;
  const format = { [DocumentType.Word]: "DOCX", [DocumentType.Cell]: "XLSX", [DocumentType.Slide]: "PPTX" }[type as string];
  if (!format) throw new Error(`No export format for ${type}`);
  const blobs = new Map<string, Blob>();
  const createObjectURL = URL.createObjectURL;
  const click = HTMLAnchorElement.prototype.click;
  let captured: Blob | null = null;
  URL.createObjectURL = (obj: Blob | MediaSource) => {
    const url = createObjectURL.call(URL, obj);
    if (obj instanceof Blob) blobs.set(url, obj);
    return url;
  };
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download && blobs.has(this.href)) captured = blobs.get(this.href)!;
    else click.call(this);
  };
  try {
    const download = Asc.editor!.asc_DownloadAs as (options: unknown) => void;
    download.call(Asc.editor, new Asc.asc_CDownloadOptions!(Asc.c_oAscFileType![format]!));
    for (let i = 0; i < 120 && !captured; i++) await new Promise((r) => setTimeout(r, 250));
  } finally {
    URL.createObjectURL = createObjectURL;
    HTMLAnchorElement.prototype.click = click;
  }
  if (!captured) throw new Error("Export did not produce a file within 30s");
  return captured as Blob;
}

export async function runOfficeSmoke({ frame, bridge, documentType, exportFile = true }: SmokeOptions) {
  const steps: Step[] = [];
  const check = async (step: string, fn: () => Promise<unknown> | unknown) => {
    const t0 = performance.now();
    try {
      const detail = await fn();
      steps.push({ step, ok: true, ms: Math.round(performance.now() - t0), detail: detail === undefined ? undefined : JSON.stringify(detail).slice(0, 160) });
    } catch (error) {
      steps.push({ step, ok: false, ms: Math.round(performance.now() - t0), detail: (error as Error).message });
    }
  };
  const assert = (cond: unknown, message: string) => {
    if (!cond) throw new Error(message);
  };

  const win = frame.contentWindow as EditorWindow;
  const api = win.Asc?.editor ?? {};
  const type = documentType;
  const isWord = type === DocumentType.Word;
  const isCell = type === DocumentType.Cell;
  const isSlide = type === DocumentType.Slide;

  // 1. The sdkjs exports everything relies on.
  await check("sdkjs exports callCommand/callMethod", () => {
    assert(typeof api.callCommand === "function" && typeof api.callMethod === "function", "callCommand/callMethod missing");
  });
  await check("sdkjs exports Undo/Redo", () => {
    assert(typeof (api.Undo ?? api.asc_Undo) === "function" && typeof (api.Redo ?? api.asc_Redo) === "function", "Undo/Redo missing");
  });
  if (exportFile) {
    await check("sdkjs exports asc_DownloadAs", () => {
      assert(typeof api.asc_DownloadAs === "function" && win.Asc?.asc_CDownloadOptions && win.Asc?.c_oAscFileType, "download API missing");
    });
  }

  // 2. Bridge semantics.
  await check("callCommand returns values", async () => {
    const v = await bridge.callCommand<number>("return scope.x * 2;", { scope: { x: 21 }, recalculate: false, timeout: 5000 });
    assert(v === 42, `expected 42, got ${v}`);
  });
  await check("callCommand reports script errors", async () => {
    const error = await bridge.callCommand("return Api.__missing__();", { recalculate: false, timeout: 5000 }).then(() => null, (e: Error) => e);
    assert(error && /not a function/.test(error.message), `unexpected: ${error?.message}`);
  });
  await check("callMethod GetVersion", async () => {
    const v = await bridge.callMethod<string>("GetVersion", [], { timeout: 5000 });
    assert(typeof v === "string" && /^\d+\./.test(v), `version: ${v}`);
    return v;
  });

  // 3. Tools.
  const tools = Object.fromEntries(
    createOfficeTools({ bridge, documentType: type, getTitle: () => "smoke", signal: new AbortController().signal }).map((t) => [t.name, t]),
  );
  const call = async (name: string, input: Record<string, unknown> = {}) => {
    const tool = tools[name];
    assert(tool, `tool ${name} not registered`);
    const result = await tool!.execute(input);
    const text = result.content[0]?.text ?? "";
    assert(!result.isError, text);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };

  await check("office_get_document_info (+selection)", async () => {
    const r = await call("office_get_document_info");
    assert("selection" in r && r.editor === type, JSON.stringify(r).slice(0, 200));
  });
  await check("office_insert_content (markdown)", () =>
    call("office_insert_content", { content: "## Smoke heading\n\n- one\n- **two**", ...(isWord ? { position: "end" } : {}) }),
  );
  if (isSlide) await check("office_add_slide", () => call("office_add_slide", { title: "Smoke slide", body: ["a", "b"] }));
  if (isCell) {
    await check("office_set_cells + formula", async () => {
      const r = await call("office_set_cells", { values: [["n", "x2"], [21, "=H2*2"]], cell: "H1" });
      assert(String(r.values?.[1]?.[1]) === "42", `formula result: ${JSON.stringify(r.values)}`);
      return r.address;
    });
  }
  await check("office_insert_media (image)", () =>
    call("office_insert_media", { url: sampleImage("#2a7"), width: 120, ...(isWord ? { position: "end" } : isCell ? { cell: "H5" } : {}) }),
  );
  await check("office_insert_media (video)", () =>
    call("office_insert_media", {
      url: "https://example.com/smoke.mp4",
      poster: sampleImage("#27a"),
      width: 160,
      ...(isWord ? { position: "end" } : isCell ? { cell: "H12" } : {}),
    }),
  );
  await check("office_read_document", async () => {
    const r = await call("office_read_document", isCell ? { range: "H1:I2" } : {});
    const text = JSON.stringify(r);
    assert(isCell ? text.includes("x2") : text.includes("Smoke"), "inserted content not found");
  });
  await check("office_search_replace", async () => {
    const r = await call("office_search_replace", { search: isCell ? "x2" : "Smoke", replace: isCell ? "double" : "Checked" });
    assert(r.replaced >= 1, `replaced ${r.replaced}`);
    return r;
  });
  await check("comment via office_run_script", () =>
    call("office_run_script", {
      code: isWord
        ? "var r = Api.GetDocument().Search('one', false)[0]; r.AddComment('smoke', 'Smoke'); return Api.GetDocument().GetAllComments().length;"
        : isCell
          ? "Api.GetActiveSheet().GetRange('H1').AddComment('smoke', 'Smoke'); return 1;"
          : "return 1;",
    }),
  );
  await check("office_run_script + log", async () => {
    const r = await call("office_run_script", { code: "log('hi', scope.n); return scope.n + 1;", scope: { n: 1 } });
    assert(r.result === 2 && r.logs?.[0] === "hi 1", JSON.stringify(r));
  });
  await check("office_undo + redo", async () => {
    await call("office_insert_content", { content: "undo-me", format: "text", ...(isWord ? { position: "end" } : {}) });
    const u = await call("office_undo", { steps: 1 });
    assert(u.steps === 1, JSON.stringify(u));
    const r = await call("office_undo", { action: "redo", steps: 1 });
    assert(r.steps === 1, JSON.stringify(r));
  });

  // 4. Export through x2t and inspect the package.
  if (exportFile) {
    await check("export keeps images and video objects", async () => {
      const blob = await exportDocument(win, type);
      const zip = await unzip(blob);
      const prefix = isWord ? "word/" : isCell ? "xl/" : "ppt/";
      const media = zip.names.filter((n) => n.startsWith(prefix + "media/"));
      const embeddings = zip.names.filter((n) => n.startsWith(prefix + "embeddings/"));
      const parts = zip.names.filter((n) => /\.xml$/.test(n) && /(document|sheet\d+|slide\d+)\.xml$/.test(n));
      let progIds = 0;
      for (const part of parts) {
        progIds += ((await zip.read(part)).match(new RegExp(VIDEO_PLAYER_GUID.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length;
      }
      assert(media.length >= 2, `media files: ${media.length}`);
      assert(embeddings.length >= 1 && progIds >= 1, `video OLE missing (embeddings ${embeddings.length}, progIds ${progIds})`);
      return { bytes: blob.size, media: media.length, embeddings: embeddings.length };
    });
  }

  const failed = steps.filter((s) => !s.ok);
  console.table(steps);
  console.info(`[webmcp smoke] ${type}: ${steps.length - failed.length}/${steps.length} passed`);
  return { documentType: type, passed: steps.length - failed.length, failed: failed.length, steps };
}
