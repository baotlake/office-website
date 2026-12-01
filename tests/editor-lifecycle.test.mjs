import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-editor-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

async function bundle(entry, filename, stubs) {
  const result = await build({
    entryPoints: [entry], bundle: true, format: "esm", write: false,
    jsx: "automatic", define: { "import.meta.env.VITE_APP_ROOT": '"/v1"' },
    plugins: [{
      name: "browser-dependencies",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path }) =>
          path in stubs ? { path, namespace: "stub" } : undefined);
        builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) =>
          ({ contents: stubs[path] }));
      },
    }],
  });
  const file = path.join(temporaryDir, filename);
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

let effect;
globalThis.__editorTest = { capture: (callback) => { effect = callback; } };
const { EditorPage } = await bundle("src/components/editor/page.tsx", "page.mjs", {
  react: `
    export const useLayoutEffect = globalThis.__editorTest.capture;
    export const useEffect = () => {};
    export const useRef = () => ({current: null});
    export const useState = () => [false, () => {}];`,
  "react/jsx-runtime": "export const jsx=()=>({}),jsxs=jsx,Fragment='fragment';",
  "@/store": `
    export const useAppStore = Object.assign(fn => fn({theme: 'theme-white'}), {
      getState: () => ({ localFonts: false }),
    });
    export const useResolvedLanguage = () => 'en';
    export const useHasHydrated = () => true;`,
  "@/utils/editor/utils": `
    export const API_JS='/api.js',APP_ROOT='/v1',PRELOAD_HTML='/preload.html';
    export const getDocumentType=()=>'word';`,
  "@/utils/editor/session": "export const getEditorServer=()=>globalThis.__editorTest.server;",
  "@/utils/editor/socket": "export default {}; export const MockSocket={on(){},off(){}};",
  "@/utils/editor/fetch": "export const createFetchProxy=()=>({});",
  "@/utils/editor/xhr": "export const createXHRProxy=()=>({});",
  "@/utils/extension": "export const createExtensionLoader=()=>({});",
  "@/components/install-extension-dialog": "export default ()=>null;",
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function mount({ ready = true } = {}) {
  const request = deferred();
  const script = new EventTarget();
  const instances = [];
  let signal;
  let appended = false;
  function DocEditor() {
    const instance = { destroyed: false, destroyEditor() { this.destroyed = true; } };
    instances.push(instance);
    return instance;
  }
  DocEditor.version = () => "9.3";
  globalThis.__editorTest.server = {
    handleConnect() {}, handleDisconnect() {},
    openNew(_type, options) { signal = options.signal; return request.promise; },
    getDocument: () => ({ fileType: "docx" }), getUser: () => ({}), setClient() {},
  };
  globalThis.location = { origin: "http://localhost" };
  globalThis.window = {
    location: { search: "?new=docx" },
    DocsAPI: ready ? { DocEditor } : undefined,
  };
  globalThis.document = {
    querySelector: () => appended ? script : null,
    createElement: () => script,
    head: { appendChild() { appended = true; } },
  };
  EditorPage();
  const cleanup = effect();
  return { request, script, instances, signal, cleanup, DocEditor };
}

const { EditorServer } = await bundle("src/utils/editor/server.ts", "server.mjs", {
  "./x2t": "export const converter = {};",
});

test("leaving before the blank document loads cancels initialization", async () => {
  const mounted = mount();
  mounted.cleanup();
  assert.equal(mounted.signal.aborted, true);
  // Even a loader that ignores abort must not create an editor after cleanup.
  mounted.request.resolve();
  await flush();
  assert.equal(mounted.instances.length, 0);
});

test("a DocsAPI script loaded after unmount cannot create an editor", async () => {
  const mounted = mount({ ready: false });
  mounted.request.resolve();
  await flush();
  mounted.cleanup();
  window.DocsAPI = { DocEditor: mounted.DocEditor };
  mounted.script.dispatchEvent(new Event("load"));
  assert.equal(mounted.instances.length, 0);
});

test("an active page creates one editor and destroys it on cleanup", async () => {
  const mounted = mount({ ready: false });
  mounted.request.resolve();
  await flush();
  window.DocsAPI = { DocEditor: mounted.DocEditor };
  mounted.script.dispatchEvent(new Event("load"));
  assert.equal(mounted.instances.length, 1);
  mounted.cleanup();
  assert.equal(mounted.instances[0].destroyed, true);
});

test("an aborted blank document cannot overwrite an existing session", async () => {
  const server = new EditorServer();
  const originalFetch = globalThis.fetch;
  const responseBody = deferred();
  const controller = new AbortController();
  try {
    globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
    await server.openNew("docx");
    const previous = server.getDocument();
    globalThis.fetch = async (_url, options) => {
      assert.equal(options.signal, controller.signal);
      return { ok: true, arrayBuffer: () => responseBody.promise };
    };
    const loading = server.openNew("xlsx", { signal: controller.signal });
    await flush();
    controller.abort();
    responseBody.resolve(new ArrayBuffer(2));
    await assert.rejects(loading, { name: "AbortError" });
    assert.deepEqual(server.getDocument(), previous);
  } finally {
    globalThis.fetch = originalFetch;
    for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
  }
});

test("a newer open supersedes an older file read even without an abort signal", async () => {
  const server = new EditorServer();
  const reading = deferred();
  const fileA = new File([], "A.pdf");
  fileA.arrayBuffer = () => reading.promise;
  const oldOpen = server.open(fileA);
  const cancelled = assert.rejects(oldOpen, { name: "AbortError" });
  try {
    await server.open(new File([new Uint8Array([66])], "B.pdf"));
    reading.resolve(new Uint8Array([65]).buffer);
    await cancelled;
    assert.equal(server.getDocument().title, "B.pdf");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
  } finally { for (const url of server.urlsMap.values()) URL.revokeObjectURL(url); }
});

test("an older remote load cannot overwrite a newer local document", async () => {
  const server = new EditorServer();
  const reading = deferred();
  await server.openUrl("https://example.com/A.pdf", { loader: () => reading.promise });
  const cancelled = assert.rejects(server.loadPromise, { name: "AbortError" });
  try {
    await server.open(new File([new Uint8Array([66])], "B.pdf"));
    reading.resolve(new Uint8Array([65]).buffer);
    await cancelled;
    assert.equal(server.getDocument().title, "B.pdf");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
  } finally { for (const url of server.urlsMap.values()) URL.revokeObjectURL(url); }
});

test("an older blank document fetch cannot overwrite a newer local document", async () => {
  const server = new EditorServer();
  const reading = deferred();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: () => reading.promise });
  const oldOpen = server.openNew("pdf");
  const cancelled = assert.rejects(oldOpen, { name: "AbortError" });
  try {
    await server.open(new File([new Uint8Array([66])], "B.pdf"));
    reading.resolve(new Uint8Array([65]).buffer);
    await cancelled;
    assert.equal(server.getDocument().title, "B.pdf");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
  } finally {
    globalThis.fetch = originalFetch;
    for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
  }
});
