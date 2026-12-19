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
globalThis.__editorTest = { capture: (callback) => { effect = callback; }, navigated: [] };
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
    export const getDocumentType=()=>'word';
    export const isDocumentExtension=()=>true;`,
  "@/utils/editor/session": "export const getEditorServer=()=>globalThis.__editorTest.server;",
  "@/utils/editor/warm": "export const warmEditor=async()=>{}; export const releaseEditorDownloads=()=>{}; export const getAssetBase=async()=>\"https://cdn.example/v1/\";",
  "@/utils/editor/socket": "export default {}; export const MockSocket={on(){},off(){}};",
  "@/utils/editor/fetch": "export const createFetchProxy=()=>({});",
  "@/utils/editor/xhr": "export const createXHRProxy=()=>({});",
  "@/components/install-extension-dialog": "export default ()=>null;",
  "@/components/local-fonts-card": "export const LocalFontsCard = () => null;",
  "@/hooks/use-storage-usage": "export const notifyStorageChanged = () => {};",
  "@/components/ui/sonner": "export const Toaster = () => null;",
  "@/components/editor/save-toasts": "export const createSaveToasts = () => ({}); export const downloadBlob = () => {}; export const showOpenNotice = () => {};",
  "@tanstack/react-router": "export const useNavigate = () => (to) => globalThis.__editorTest.navigated.push(to);",
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function mount({ ready = true, search = "?new=docx", hash = "", hasDocument = true } = {}) {
  const request = deferred();
  const script = new EventTarget();
  const instances = [];
  const openedUrls = [];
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
    openUrl(url, options) { openedUrls.push({ url, ...options }); },
    openDraft: async (id) => (id === "saved" ? (drafts.push(id), { id, changes: 2 }) : null),
    hasDocument: () => hasDocument, forkDraft: () => "copy", commitCheckpoint() {},
    getEditorVersion: () => ({ id: "9.3", root: "/v1", assets: "v1", x2t: "/x2t/" }),
    getDocument: () => ({ fileType: "docx", key: "doc1" }), getUser: () => ({}), setClient() {},
  };
  const drafts = [];
  const replaced = [];
  globalThis.location = { origin: "http://localhost" };
  globalThis.window = {
    location: { search, hash, origin: "http://localhost", href: "http://localhost/editor" + search + hash },
    history: { state: null, replaceState: (_state, _title, url) => replaced.push(String(url)) },
    DocsAPI: ready ? { DocEditor } : undefined,
  };
  // The page also adds a <link rel="preload"> for api.js: only the <script> counts
  globalThis.document = {
    querySelector: (selector) => (appended && selector.startsWith("script") ? script : null),
    createElement: (tag) => (tag === "script" ? script : { tag }),
    head: { appendChild(element) { if (element === script) appended = true; } },
  };
  EditorPage();
  const cleanup = effect();
  return { request, script, instances, openedUrls, drafts, replaced, signal, cleanup, DocEditor };
}

const { EditorServer } = await bundle("src/utils/editor/server.ts", "server.mjs", {
  "./x2t": "export const converter = { use() {} };",
});

// The server with an in-memory draft store that follows the real store's
// rules (a write after a missing one is refused); writes can be made to fail.
globalThis.__drafts = {
  fail: 0, // number of upcoming writes that fail
  whole: [], // whole-draft writes: { id, changes, files }
  db: new Map(), // id -> { changes, files }
  queue: Promise.resolve(),
  run(task) {
    const result = this.queue.then(() => {
      if (this.fail > 0) { this.fail--; throw new Error("write failed"); }
      return task();
    });
    this.queue = result.catch(() => {});
    return result;
  },
};
const { EditorServer: StoredServer } = await bundle("src/utils/editor/server.ts", "server-drafts.mjs", {
  "./x2t": "export const converter = { use() {} };",
  "./drafts": `
    const d = globalThis.__drafts;
    const gap = () => Object.assign(new Error("gap"), { name: "DraftGapError" });
    export const loadDraft = async () => null;
    export const saveDraftSnapshot = async () => true;
    export const hasUnsavedEdits = (meta) => (meta.revision ?? 0) > (meta.saved?.revision ?? 0);
    export const markDraftSaved = (id, saved, location) => d.run(() => {
      const draft = d.db.get(id);
      if (draft) Object.assign(draft, { saved, location });
    });
    export const saveDraftView = (id, view) => d.run(() => {
      const draft = d.db.get(id);
      if (draft) draft.view = view;
    });
    export const addDraftFile = (id, path, data) => d.run(() => {
      const draft = d.db.get(id);
      if (!draft) throw gap();
      draft.files.set(path, data);
    });
    export const writeDraft = (id, getState) => d.run(() => {
      const state = getState();
      if (!state) return false;
      d.whole.push({ id, changes: state.changes.slice(), files: [...state.files.keys()] });
      d.db.set(id, { base: state.base, view: state.view, changes: state.changes.slice(), files: new Map(state.files) });
      return true;
    });
    export const writeDraftChanges = (id, base, start, changes) => d.run(() => {
      const draft = d.db.get(id);
      if (!draft || draft.base !== base || draft.changes.length < start) throw gap();
      draft.changes.length = start;
      draft.changes.push(...changes);
    });`,
});


test("the editor accepts external URLs and metadata in the fragment", () => {
  const fileName = "预算 #1 + 2.csv";
  const url = "https://example.com/report.csv?download=1&lang=zh#section";
  const hash = "#" + new URLSearchParams({ url, fileName, fileType: "csv" });
  const mounted = mount({ search: "?editing=1", hash });
  try {
    assert.equal(mounted.openedUrls.length, 1);
    const { loader, ...file } = mounted.openedUrls[0];
    assert.deepEqual(file, { url, fileName, fileType: "csv" });
    assert.equal(typeof loader, "function");
  } finally {
    mounted.cleanup();
  }
});

test("query parameters override matching fragment fields, including empty values", () => {
  const url = `ext://${"a".repeat(32)}/legacy-ref/legacy.xlsx`;
  const search = "?" + new URLSearchParams({ url, fileName: "" });
  const hash = "#" + new URLSearchParams({
    url: "https://example.com/ignored.csv",
    fileName: "ignored.csv",
    fileType: "xlsx",
  });
  const mounted = mount({ search, hash });
  try {
    assert.equal(mounted.openedUrls.length, 1);
    const { loader, ...file } = mounted.openedUrls[0];
    assert.deepEqual(file, { url, fileName: "", fileType: "xlsx" });
    assert.equal(typeof loader, "function");
  } finally {
    mounted.cleanup();
  }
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

test("a stored draft is reopened instead of creating a document, and its source is dropped", async () => {
  const mounted = mount({ search: "?new=docx&draft=saved" });
  await flush();
  try {
    assert.deepEqual(mounted.drafts, ["saved"]);
    assert.equal(mounted.signal, undefined, "openNew is not called");
    assert.deepEqual(mounted.replaced, ["http://localhost/editor?draft=doc1"]);
  } finally { mounted.cleanup(); }
});

test("the address names the draft only once it is stored, without the source", async () => {
  const mounted = mount({ search: "?new=docx&lang=de" });
  mounted.request.resolve();
  await flush();
  try {
    assert.deepEqual(mounted.replaced, [], "an unedited document keeps its source address");
    globalThis.__editorTest.server.onDraftStored("doc1");
    assert.deepEqual(mounted.replaced, ["http://localhost/editor?lang=de&draft=doc1"]);
  } finally { mounted.cleanup(); }
  assert.equal(globalThis.__editorTest.server.onDraftStored, null, "cleanup removes the listener");
});

test("a source in the fragment is dropped once the draft is stored", async () => {
  const hash = "#" + new URLSearchParams({ url: "https://example.com/a.docx", fileName: "a.docx" });
  const mounted = mount({ search: "?editing=1", hash });
  await flush();
  try {
    globalThis.__editorTest.server.onDraftStored("doc1");
    assert.deepEqual(mounted.replaced, ["http://localhost/editor?editing=1&draft=doc1"]);
  } finally { mounted.cleanup(); }
});

test("a bare /editor without a document in memory goes home instead of a blank document", async () => {
  globalThis.__editorTest.navigated.length = 0;
  const mounted = mount({ search: "", hasDocument: false });
  await flush();
  try {
    assert.deepEqual(globalThis.__editorTest.navigated, [{ to: "/", replace: true }]);
    assert.equal(mounted.signal, undefined, "no blank document is created");
  } finally { mounted.cleanup(); }
});

function connect(server) {
  const sent = [];
  const handlers = {};
  server.socket = { server: { on: (event, fn) => { handlers[event] = fn; }, emit: (_event, msg) => sent.push(msg) } };
  server.handleConnect({ socket: server.socket });
  return { sent, message: (msg) => handlers.message(msg) };
}

test("saved edits are replayed on the next connection, minus undone ones", async () => {
  const server = new EditorServer();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  try {
    await server.openNew("docx");
    const first = connect(server);
    const save = (changes, extra = {}) => first.message({
      type: "saveChanges", changes: JSON.stringify(changes),
      startSaveChanges: true, endSaveChanges: true, deleteIndex: null, ...extra,
    });
    await save(["a", "b"]);
    await save(["c"], { deleteIndex: 2 });
    // Undo of "b" and "c", then a new edit
    await save(["d"], { deleteIndex: 1 });
    // A later chunk of the same save never truncates
    await save(["e"], { startSaveChanges: false, deleteIndex: 0 });
    // Undo without a new edit
    await first.message({ type: "unLockDocument", deleteIndex: 2 });

    const second = connect(server);
    await second.message({ type: "auth" });
    const replay = second.sent.find((msg) => msg?.type === "authChanges");
    assert.deepEqual(replay.changes.map((c) => JSON.parse(c.change)), ["a", "d"]);
    assert.ok(second.sent.indexOf(replay) < second.sent.findIndex((msg) => msg?.type === "auth"));

    assert.deepEqual(await server.openDraft(server.getDocument().key), {
      id: server.getDocument().key, documentType: "word", changes: 2,
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
  }
});

test("a new document starts without the previous document's edits or id", async () => {
  const server = new EditorServer();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  try {
    await server.openNew("docx");
    const before = server.getDocument().key;
    await connect(server).message({
      type: "saveChanges", changes: '["a"]', startSaveChanges: true, deleteIndex: null,
    });
    await server.openNew("docx");
    assert.notEqual(server.getDocument().key, before);
    assert.deepEqual(server.changes, []);
  } finally {
    globalThis.fetch = originalFetch;
    for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
  }
});

async function storedServer() {
  const server = new StoredServer();
  server.persist = true;
  Object.assign(globalThis.__drafts, { fail: 0, whole: [], db: new Map() });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode("DOCY;v5;0;").buffer });
  try { await server.openNew("docx"); } finally { globalThis.fetch = originalFetch; }
  const socket = connect(server);
  const save = (changes, extra = {}) => socket.message({
    type: "saveChanges", changes: JSON.stringify(changes),
    startSaveChanges: true, endSaveChanges: true, deleteIndex: null, ...extra,
  });
  const stored = () => globalThis.__drafts.db.get(server.getDocument().key);
  return { server, socket, save, stored, idle: () => globalThis.__drafts.queue.then(flush) };
}

test("a document is stored on its first edit, not when it is opened", async () => {
  const { server, save, stored, idle } = await storedServer();
  server.addMedia("pic.png", new Uint8Array([1]));
  await idle();
  assert.equal(stored(), undefined);
  assert.equal(globalThis.__drafts.whole.length, 0);
  await save(["a"]);
  await idle();
  assert.deepEqual(stored().changes, ["a"]);
  // Media added before the first edit are stored with it
  assert.deepEqual([...stored().files.keys()].sort(), ["Editor.bin", "media/pic.png"]);
  server.addMedia("later.png", new Uint8Array([2]));
  await idle();
  assert.ok(stored().files.has("media/later.png"));
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a copy for another tab is stored only if the document was", async () => {
  const unedited = await storedServer();
  const copy = unedited.server.forkDraft();
  await unedited.idle();
  assert.equal(globalThis.__drafts.db.has(copy), false);

  const edited = await storedServer();
  await edited.save(["a"]);
  const editedCopy = edited.server.forkDraft();
  await edited.idle();
  assert.deepEqual(globalThis.__drafts.db.get(editedCopy).changes, ["a"]);
  for (const s of [unedited.server, edited.server]) for (const url of s.urlsMap.values()) URL.revokeObjectURL(url);
});

test("edits are written at their position: undone ones are dropped", async () => {
  const { server, save, stored, idle } = await storedServer();
  await save(["a", "b"]);
  await idle();
  await save(["c"], { deleteIndex: 1 });
  await save(["d"]);
  await idle();
  assert.deepEqual(stored().changes, ["a", "c", "d"]);
  assert.equal(globalThis.__drafts.whole.length, 1, "only the first edit writes the whole draft");
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a failed write rewrites the whole draft with every edit made since", async () => {
  const { server, save, stored, idle } = await storedServer();
  await save(["a"]);
  await idle();
  globalThis.__drafts.fail = 1;
  await save(["b"]);
  await idle();
  assert.deepEqual(stored().changes, ["a", "b"]);
  assert.equal(globalThis.__drafts.whole.length, 2);
  assert.equal(server.needsRepair, false);
  await save(["c"]);
  await idle();
  assert.deepEqual(stored().changes, ["a", "b", "c"]);
  assert.equal(globalThis.__drafts.whole.length, 2, "back to writing edits only");
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a lost write is refused afterwards instead of leaving a hole", async () => {
  const { server, save, stored, idle } = await storedServer();
  await save(["a"]);
  await idle();
  // Writes that fail: the edit and the rewrite after it
  globalThis.__drafts.fail = 2;
  await save(["b"]);
  await idle();
  // The stored draft is older but consistent
  assert.deepEqual(stored().changes, ["a"]);
  assert.equal(server.needsRepair, true);
  await save(["c"]);
  await idle();
  assert.deepEqual(stored().changes, ["a", "b", "c"]);
  assert.equal(server.needsRepair, false);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

async function checkpointRequest(server, bin) {
  const cmd = { c: "save", title: "New Document.docx", outputformat: 65, savetype: 3 };
  const url = `http://localhost/downloadas/${server.getDocument().key}?cmd=${encodeURIComponent(JSON.stringify(cmd))}`;
  return server.handleRequest(new Request(url, { method: "POST", body: bin }));
}

test("a checkpoint becomes the base only once its editor is replaced", async () => {
  const { server, socket, save, stored, idle } = await storedServer();
  let ready = 0;
  server.onCheckpointReady = () => ready++;
  await save(["a", "b", "c"]);
  await socket.message({ type: "auth" });
  server.beginCheckpoint();
  const bin = new TextEncoder().encode("DOCY;v5;3;abc");
  await checkpointRequest(server, bin);
  // The page is told from a timer: setImmediate may run before it
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(ready, 1);
  // Still the old base: the running editor's edits refer to its own objects
  assert.notDeepEqual(server.fsMap.get("Editor.bin"), bin);
  assert.deepEqual(server.changes, ["a", "b", "c"]);

  assert.equal(server.commitCheckpoint(), true);
  await idle();
  assert.deepEqual(server.fsMap.get("Editor.bin"), bin);
  assert.deepEqual(server.changes, []);
  assert.deepEqual(stored().changes, []);
  assert.deepEqual(stored().files.get("Editor.bin"), bin);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("an edit sent during a checkpoint cancels it", async () => {
  for (const editAfterUpload of [false, true]) {
    const { server, save } = await storedServer();
    await save(["a"]);
    server.beginCheckpoint();
    const before = server.fsMap.get("Editor.bin");
    if (!editAfterUpload) await save(["b"]);
    await checkpointRequest(server, new TextEncoder().encode("DOCY;v5;1;a"));
    if (editAfterUpload) await save(["b"]);
    assert.equal(server.commitCheckpoint(), false);
    assert.equal(server.fsMap.get("Editor.bin"), before);
    assert.deepEqual(server.changes, ["a", "b"]);
    for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
  }
});

test("a checkpoint is skipped when the editor did not send Editor.bin", async () => {
  const { server, save } = await storedServer();
  await save(["a"]);
  server.beginCheckpoint();
  const before = server.fsMap.get("Editor.bin");
  await checkpointRequest(server, new Uint8Array([1, 2, 3]));
  assert.equal(server.fsMap.get("Editor.bin"), before);
  assert.deepEqual(server.changes, ["a"]);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a draft that was never stored sends the user home instead of a blank document", async () => {
  globalThis.__editorTest.navigated.length = 0;
  const mounted = mount({ search: "?draft=missing" });
  await flush();
  try {
    assert.deepEqual(globalThis.__editorTest.navigated, [{ to: "/", replace: true }]);
    assert.equal(mounted.signal, undefined, "no blank document is created");
    assert.deepEqual(mounted.replaced, []);
  } finally { mounted.cleanup(); }
});

test("a missing draft falls back to the address's own source", async () => {
  globalThis.__editorTest.navigated.length = 0;
  const search = "?" + new URLSearchParams({ url: "/files/a.docx", fileType: "docx", fileName: "a.docx", draft: "missing" });
  const mounted = mount({ search });
  await flush();
  try {
    assert.deepEqual(globalThis.__editorTest.navigated, []);
    assert.equal(mounted.openedUrls.length, 1);
    // The site's own files are fetched directly, without the extension
    assert.deepEqual(mounted.openedUrls[0], { url: "/files/a.docx", fileType: "docx", fileName: "a.docx" });
  } finally { mounted.cleanup(); }
});


test("the page is told a draft is stored only after its first write succeeds", async () => {
  const { server, save, idle } = await storedServer();
  const told = [];
  server.onDraftStored = (id) => told.push(id);
  await idle();
  assert.deepEqual(told, [], "opening stores nothing");
  globalThis.__drafts.fail = 1;
  await save(["a"]);
  await idle();
  assert.deepEqual(told, [], "a failed write keeps the source address");
  await save(["b"]); // retries the whole write
  await idle();
  assert.deepEqual(told, [server.getDocument().key]);
  await save(["c"]);
  await idle();
  assert.equal(told.length, 1, "appending edits does not tell it again");
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("an editor that connects while the next document loads gets no edits of the previous one", async () => {
  const { server, socket, save, idle } = await storedServer();
  await save(["a", "b"]);
  await idle();
  const loading = deferred();
  await server.openUrl("https://example.com/next.pdf", { fileType: "pdf", loader: () => loading.promise });
  const next = server.getDocument().key;
  const sentBefore = socket.sent.length;
  const authorized = socket.message({ type: "auth" });
  await flush();
  assert.equal(socket.sent.slice(sentBefore).some((m) => m?.type === "authChanges"), false, "waits for the document");
  loading.resolve(new TextEncoder().encode("%PDF-1.7").buffer);
  await authorized;
  const replay = socket.sent.slice(sentBefore).find((m) => m?.type === "authChanges");
  assert.deepEqual(replay.changes, []);
  assert.equal(server.getDocument().key, next);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a queued first write completes after another document is opened", async () => {
  const { server, save, idle } = await storedServer();
  const first = server.getDocument().key;
  const gate = deferred();
  globalThis.__drafts.queue = gate.promise; // writes wait
  await save(["a"]);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode("DOCY;v5;0;").buffer });
  try { await server.openNew("docx"); } finally { globalThis.fetch = originalFetch; }
  assert.notEqual(server.getDocument().key, first);
  gate.resolve();
  await idle();
  assert.deepEqual(globalThis.__drafts.db.get(first).changes, ["a"]);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("edits after a checkpoint whose write failed never land on the old Editor.bin", async () => {
  const { server, socket, save, stored, idle } = await storedServer();
  await save(["a", "b", "c"]);
  await idle();
  const oldBin = stored().files.get("Editor.bin");
  await socket.message({ type: "auth" });
  server.beginCheckpoint();
  const bin = new TextEncoder().encode("DOCY;v5;3;abc");
  await checkpointRequest(server, bin);
  globalThis.__drafts.fail = 1; // the checkpoint's write
  assert.equal(server.commitCheckpoint(), true);
  // The rebuilt editor's first edit, queued before the failure is known
  await socket.message({ type: "auth" });
  await save(["x"]);
  await idle();
  const draft = stored();
  assert.deepEqual(draft.files.get("Editor.bin"), bin);
  assert.deepEqual(draft.changes, ["x"]);
  assert.notDeepEqual(draft.files.get("Editor.bin"), oldBin);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("the position is kept in memory until the first edit stores it with the draft", async () => {
  const { server, save, stored, idle } = await storedServer();
  server.setView({ kind: "word", paragraph: 5 });
  await idle();
  assert.equal(stored(), undefined, "an unedited document stores nothing");
  assert.deepEqual(server.getView(), { kind: "word", paragraph: 5 });
  await save(["a"]);
  await idle();
  assert.deepEqual(stored().view, { kind: "word", paragraph: 5 });
  server.setView({ kind: "word", paragraph: 9 });
  await idle();
  assert.deepEqual(stored().view, { kind: "word", paragraph: 9 });
  assert.deepEqual(stored().changes, ["a"], "the position does not touch the edits");
  // A new document starts without the previous position
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode("DOCY;v5;0;").buffer });
  try { await server.openNew("docx"); } finally { globalThis.fetch = originalFetch; }
  assert.equal(server.getView(), null);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

test("a save sent in parts gets every part: the editor waits for savePartChanges", async () => {
  const { server, socket, save, stored, idle } = await storedServer();
  const sentBefore = socket.sent.length;
  await save(["a", "b"], { endSaveChanges: false });
  await save(["c"], { startSaveChanges: false, endSaveChanges: false });
  await save(["d"], { startSaveChanges: false, endSaveChanges: true });
  const replies = socket.sent.slice(sentBefore).map((m) => m.type);
  assert.deepEqual(replies, ["savePartChanges", "savePartChanges", "unSaveLock"]);
  await idle();
  assert.deepEqual(server.changes, ["a", "b", "c", "d"]);
  assert.deepEqual(stored().changes, ["a", "b", "c", "d"]);
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
});

