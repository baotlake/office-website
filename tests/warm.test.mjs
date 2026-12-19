// Downloading the editor's files ahead of time (src/utils/editor/warm.ts).
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-warm-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({
  entryPoints: ["src/utils/editor/warm.ts"], bundle: true, format: "esm", write: false,
  define: { "import.meta.env": "{}" },
  alias: { "@": path.resolve("src") },
});
const file = path.join(temporaryDir, "warm.mjs");
writeFileSync(file, result.outputFiles[0].text);

const CDN = "https://cdn.example/v9.3.0.24-1/";
let requests;
let preloadHtml;
let preloadOk = true;
const storage = new Map();
globalThis.location = { origin: "https://site.example", href: "https://site.example/" };
globalThis.localStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
globalThis.fetch = (url, init = {}) => {
  if (String(url).endsWith("preload.html")) return Promise.resolve({ ok: preloadOk, text: async () => preloadHtml });
  const request = { url, priority: init.priority, aborted: false, finish: null };
  requests.push(request);
  return new Promise((resolve, reject) => {
    request.finish = () => resolve({ arrayBuffer: async () => new ArrayBuffer(1) });
    init.signal?.addEventListener("abort", () => { request.aborted = true; reject(new DOMException("aborted", "AbortError")); });
  });
};
const warm = await import(pathToFileURL(file).href);

beforeEach(() => {
  requests = [];
  preloadHtml = `<html><head><base href="${CDN}web-apps/apps/api/documents/"></head></html>`;
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const names = () => requests.map((r) => r.url.replace(CDN, ""));

test("each editor's own files, and the PDF editor on the word sdk", () => {
  assert.deepEqual(warm.editorFiles("cell"), [
    "web-apps/apps/spreadsheeteditor/main/resources/css/app.css",
    "sdkjs/cell/css/main.css",
    "web-apps/apps/spreadsheeteditor/main/app.js",
    "sdkjs/cell/sdk-all-min.js",
    "sdkjs/cell/sdk-all.js",
    "web-apps/apps/spreadsheeteditor/main/code.js",
  ]);
  assert.ok(warm.editorFiles("pdf").includes("sdkjs/word/sdk-all.js"));
  assert.ok(warm.editorFiles("pdf").includes("web-apps/apps/pdfeditor/main/app.js"));
  assert.ok(warm.editorFiles("draw").includes("sdkjs/visio/sdk-all.js"));
});

test("files come from the editor pages' <base href>, which is remembered", async () => {
  assert.equal(await warm.getAssetBase(), CDN);
  assert.equal(storage.get("office-editor-asset-base:/v9.3.0.24-2-cf"), CDN);
});

test("the editor's files and the shared ones start at once, each only once", async () => {
  const first = warm.warmEditor("word", { priority: "high" });
  await tick();
  const started = names();
  assert.ok(started.includes("sdkjs/word/sdk-all.js"));
  assert.ok(started.includes("sdkjs/common/libfont/engine/fonts.wasm"));
  assert.ok(requests.every((r) => r.priority === "high"));
  void warm.warmEditor("word");
  await tick();
  assert.equal(requests.length, started.length, "not downloaded twice");
  requests.forEach((r) => r.finish());
  await first;
});

test("opening an editor stops other editors' background downloads, not its own", async () => {
  void warm.warmFiles([...warm.editorFiles("slide"), ...warm.editorFiles("cell")], { background: true, priority: "low" });
  await tick();
  void warm.warmEditor("cell", { priority: "high" });
  await tick();
  const byName = Object.fromEntries(requests.map((r) => [r.url.replace(CDN, ""), r]));
  assert.equal(byName["sdkjs/slide/sdk-all.js"].aborted, true);
  assert.equal(byName["sdkjs/cell/sdk-all.js"].aborted, false);
  assert.equal(byName["sdkjs/cell/sdk-all.js"].priority, "low", "the running download is kept, not restarted");
  requests.forEach((r) => !r.aborted && r.finish());
});

test("a stopped download can start again later", async () => {
  void warm.warmFiles(["sdkjs/visio/sdk-all.js"], { background: true });
  await tick();
  void warm.warmEditor("word");
  await tick();
  const before = requests.length;
  void warm.warmEditor("draw");
  await tick();
  assert.ok(names().slice(before).includes("sdkjs/visio/sdk-all.js"));
  requests.forEach((r) => !r.aborted && r.finish());
});

test("only spare connections get the other editors", () => {
  const set = (connection) => Object.defineProperty(globalThis, "navigator", { value: { connection }, configurable: true });
  set(undefined);
  assert.equal(warm.canPrefetchMore(), true);
  set({ saveData: true });
  assert.equal(warm.canPrefetchMore(), false);
  set({ effectiveType: "slow-2g" });
  assert.equal(warm.canPrefetchMore(), false);
  set({ effectiveType: "4g" });
  assert.equal(warm.canPrefetchMore(), true);
});

test("a stopped download is forgotten at once: asking again starts a new one", async () => {
  const controller = new AbortController();
  void warm.warmFiles(["sdkjs/slide/sdk-all-min.js"], { signal: controller.signal });
  await tick();
  controller.abort();
  // Right away, before the stopped fetch has settled
  void warm.warmFiles(["sdkjs/slide/sdk-all-min.js"]);
  await tick();
  const runs = requests.filter((r) => r.url.endsWith("slide/sdk-all-min.js"));
  assert.equal(runs.length, 2);
  assert.equal(runs[0].aborted, true);
  assert.equal(runs[1].aborted, false);
  runs[1].finish();
});

test("a closed editor's downloads go on, and the next editor may stop them", async () => {
  void warm.warmEditor("slide", { priority: "high" });
  await tick();
  warm.releaseEditorDownloads();
  const slide = requests.find((r) => r.url.endsWith("slide/sdk-all.js") && !r.aborted && !r.done);
  assert.equal(slide.aborted, false, "not stopped by closing the editor");
  void warm.warmEditor("cell", { priority: "high" });
  await tick();
  assert.equal(slide.aborted, true, "stopped by an editor that doesn't need it");
  requests.forEach((r) => !r.aborted && r.finish());
});

test("an error page is not remembered as the editor pages' address", async () => {
  storage.clear();
  preloadOk = false;
  try {
    const fresh = await import(pathToFileURL(file).href + "?fresh");
    assert.equal(await fresh.getAssetBase(), "https://site.example/v9.3.0.24-2-cf/");
    assert.equal(storage.size, 0);
  } finally {
    preloadOk = true;
  }
});

test("files the browser extension holds are not downloaded", async () => {
  const meta = { content: JSON.stringify({ "v9.3.0.24-1": "chrome-extension://abc/editor/9.3.0.24-1/" }) };
  globalThis.document = { querySelector: (selector) => (selector.includes("office-editor-assets") ? meta : null) };
  try {
    const fresh = await import(pathToFileURL(file).href + "?extension");
    await fresh.warmEditor("word", { priority: "high" });
    assert.equal(requests.length, 0);
  } finally {
    delete globalThis.document;
  }
});
