import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-pwa-test-"));
const bundled = await build({
  entryPoints: ["src/utils/pwa.ts"], bundle: true, format: "esm", write: false,
});
const modulePath = path.join(temporaryDir, "pwa.mjs");
writeFileSync(modulePath, bundled.outputFiles[0].text);
const { createFileLaunchConsumer } = await import(pathToFileURL(modulePath).href);
let providerEffect;
globalThis.__pwaTest = { captureEffect: (effect) => { providerEffect = effect; } };
const providerStubs = {
  react: `
    export const createContext = () => ({Provider: 'provider'});
    export const useContext = () => null;
    export const useCallback = fn => fn;
    export const useRef = value => ({current: value});
    export const useState = value => [value, () => {}];
    export const useEffect = globalThis.__pwaTest.captureEffect;`,
  "react/jsx-runtime": "export const jsx = (_type, props) => props.value;",
  "@tanstack/react-router": `
    export const useNavigate = () => globalThis.__pwaTest.navigate;
    export const useRouter = () => globalThis.__pwaTest.router;`,
  "@/utils/editor/session": "export const getEditorServer = () => globalThis.__pwaTest.server;",
  "@/utils/recent-files": "export const addRecentFile = handle => globalThis.__pwaTest.remember(handle);",
  "@/utils/site-worker": "export const registerSiteWorker = async () => null;",
  "./versions": "export const getEditorVersion = (id) => ({ id: id || '9.3' }); export const getPreferredEditorVersion = () => ({ id: '9.3' });",
};
const providerBundle = await build({
  entryPoints: ["src/components/pwa-provider.tsx"], bundle: true, format: "esm",
  jsx: "automatic", write: false,
  plugins: [{ name: "provider-dependencies", setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) =>
      path in providerStubs ? { path, namespace: "stub" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) =>
      ({ contents: providerStubs[path] }));
  } }],
});
const providerPath = path.join(temporaryDir, "provider.mjs");
writeFileSync(providerPath, providerBundle.outputFiles[0].text);
const { PwaProvider } = await import(pathToFileURL(providerPath).href);
const serverBundle = await build({
  entryPoints: ["src/utils/editor/server.ts"], bundle: true, format: "esm", write: false,
  define: { "import.meta.env.VITE_APP_ROOT": '"/v1"' },
  plugins: [{ name: "converter", setup(builder) {
    builder.onResolve({ filter: /^\.\/x2t$/ }, () => ({ path: "converter", namespace: "stub" }));
    builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      contents: "export const converter = {use() {}, convert: params => globalThis.__pwaTest.convert(params)};",
    }));
  } }],
});
const serverPath = path.join(temporaryDir, "server.mjs");
writeFileSync(serverPath, serverBundle.outputFiles[0].text);
const { EditorServer } = await import(pathToFileURL(serverPath).href);
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

function setup(overrides = {}) {
  const opened = [], errors = [];
  const controller = new AbortController();
  let busy = false;
  const consume = createFileLaunchConsumer({
    isActive: () => true,
    openFile: async (file, handle) => { opened.push({ file, handle }); },
    onStart: () => { busy = true; return controller.signal; },
    onError: (error) => errors.push(error),
    onFinish: () => { busy = false; },
    ...overrides,
  });
  return { consume, opened, errors, isBusy: () => busy };
}

test("a file launch opens the granted file and preserves its handle", async () => {
  const state = setup();
  const file = new File(["document"], "report.docx");
  const handle = { getFile: async () => file };
  await state.consume({ files: [handle] });
  assert.deepEqual(state.opened, [{ file, handle }]);
  assert.equal(state.isBusy(), false);
});

test("an ordinary app launch does not initialize an empty editor", async () => {
  const state = setup();
  await state.consume({ files: [] });
  await state.consume({});
  assert.equal(state.opened.length, 0);
  assert.equal(state.errors.length, 0);
});

test("leaving the file entry page while reading does not open an editor", async () => {
  let active = true, finishReading;
  const state = setup({ isActive: () => active });
  const handle = { getFile: () => new Promise((resolve) => { finishReading = resolve; }) };
  const pending = state.consume({ files: [handle] });
  assert.equal(state.isBusy(), true);
  active = false;
  finishReading(new File([], "report.pdf"));
  await pending;
  assert.equal(state.opened.length, 0);
  assert.equal(state.isBusy(), false);
});

test("file access failure provides a recoverable error", async (context) => {
  context.mock.method(console, "error", () => {});
  const state = setup();
  await state.consume({ files: [{ getFile: async () => { throw new Error("Permission denied"); } }] });
  assert.deepEqual(state.errors, ["open-failed"]);
  assert.equal(state.opened.length, 0);
  assert.equal(state.isBusy(), false);
});

test("unexpected multi-file launches do not silently overwrite documents", async () => {
  const state = setup();
  const handle = { getFile: async () => new File([], "report.docx") };
  await state.consume({ files: [handle, handle] });
  assert.deepEqual(state.errors, ["multiple-files"]);
  assert.equal(state.opened.length, 0);
});

test("file handling is ignored outside the launch entry page", async () => {
  const state = setup({ isActive: () => false });
  await state.consume({ files: [{ getFile() { throw new Error("Must not read"); } }] });
  assert.equal(state.opened.length, 0);
  assert.equal(state.errors.length, 0);
});

test("the manifest uses a new client per file and valid install icons", () => {
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  assert.equal(manifest.launch_handler.client_mode, "navigate-new");
  assert.equal(manifest.file_handlers[0].launch_type, "multiple-clients");
  assert.equal(manifest.file_handlers[0].action, "/open");
  for (const icon of manifest.icons) {
    const png = readFileSync(`public${icon.src}`);
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }
});

function mountProvider({ queueSupported = true, rememberFails = false, server } = {}) {
  let consumer, beforeNavigate;
  const opened = [], remembered = [], navigations = [];
  globalThis.__pwaTest.server = server ?? { open: async (file) => { opened.push(file); } };
  globalThis.__pwaTest.router = {
    subscribe(event, callback) {
      assert.equal(event, "onBeforeNavigate");
      beforeNavigate = callback;
      return () => { beforeNavigate = undefined; };
    },
  };
  globalThis.__pwaTest.remember = async (handle) => {
    remembered.push(handle);
    if (rememberFails) throw new Error("Storage unavailable");
  };
  globalThis.__pwaTest.navigate = async (options) => {
    beforeNavigate?.();
    navigations.push(options);
    window.location.pathname = options.to;
  };
  globalThis.window = Object.assign(new EventTarget(), {
    location: { pathname: "/open" },
    matchMedia: () => ({ matches: false }),
    launchQueue: queueSupported ? { setConsumer: (callback) => { consumer = callback; } } : undefined,
  });
  PwaProvider({ children: null });
  const cleanup = providerEffect();
  return {
    cleanup, opened, remembered, navigations,
    launch: params => consumer(params),
    transition(pathname) { beforeNavigate?.(); window.location.pathname = pathname; },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("a browser launch reuses the editor session and records the file handle", async () => {
  const state = mountProvider();
  const file = new File([], "report.docx");
  const handle = { getFile: async () => file };
  try {
    state.launch({ files: [handle] });
    await flush();
    assert.deepEqual(state.opened, [file]);
    assert.deepEqual(state.remembered, [handle]);
    assert.deepEqual(state.navigations, [{ to: "/editor", replace: true }]);
  } finally { state.cleanup(); }
});

test("recent-file storage failure does not block opening a granted file", async (context) => {
  context.mock.method(console, "error", () => {});
  const state = mountProvider({ rememberFails: true });
  try {
    state.launch({ files: [{ getFile: async () => new File([], "report.pdf") }] });
    await flush();
    assert.equal(state.opened.length, 1);
    assert.equal(state.navigations[0].to, "/editor");
  } finally { state.cleanup(); }
});

test("browsers without launchQueue still render the app", () => {
  const state = mountProvider({ queueSupported: false });
  assert.equal(state.opened.length, 0);
  state.cleanup();
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function closeServer(server) {
  for (const url of server.urlsMap.values()) URL.revokeObjectURL(url);
}

test("leaving and returning to /open cannot revive an abandoned file launch", async () => {
  const state = mountProvider();
  const reading = deferred();
  try {
    state.launch({ files: [{ getFile: () => reading.promise }] });
    state.transition("/");
    state.transition("/open");
    reading.resolve(new File([], "A.pdf"));
    await flush();
    assert.equal(state.opened.length, 0);
    assert.equal(state.navigations.length, 0);
  } finally { state.cleanup(); }
});

test("a cancelled PWA file read cannot replace the next document's binary", async () => {
  const server = new EditorServer();
  const state = mountProvider({ server });
  const reading = deferred();
  let readStarted = false;
  const fileA = new File([], "A.pdf");
  fileA.arrayBuffer = () => { readStarted = true; return reading.promise; };
  try {
    state.launch({ files: [{ getFile: async () => fileA }] });
    await flush();
    assert.equal(readStarted, true);
    state.transition("/");
    await server.open(new File([new Uint8Array([66])], "B.pdf"));
    state.transition("/editor");
    reading.resolve(new Uint8Array([65]).buffer);
    await flush();
    assert.equal(server.getDocument().title, "B.pdf");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
    assert.equal(state.navigations.length, 0);
  } finally { state.cleanup(); closeServer(server); }
});

test("a cancelled conversion preserves the previous complete session", async () => {
  const server = new EditorServer();
  await server.open(new File([new Uint8Array([66])], "B.pdf"));
  const previous = server.getDocument();
  const converting = deferred();
  let conversionStarted = false;
  globalThis.__pwaTest.convert = () => { conversionStarted = true; return converting.promise; };
  const state = mountProvider({ server });
  try {
    state.launch({ files: [{ getFile: async () => new File([], "A.docx") }] });
    await flush();
    assert.equal(conversionStarted, true);
    assert.deepEqual(server.getDocument(), previous);
    assert.equal(state.navigations.length, 0);
    state.transition("/");
    converting.resolve({ output: new Uint8Array([65]), media: { "A.png": new Uint8Array([65]) } });
    await flush();
    assert.deepEqual(server.getDocument(), previous);
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
    assert.equal(server.fsMap.has("media/A.png"), false);
    assert.equal(state.navigations.length, 0);
  } finally { state.cleanup(); closeServer(server); }
});

test("an active cancellable launch commits metadata and converted data together", async () => {
  const server = new EditorServer();
  const converting = deferred();
  globalThis.__pwaTest.convert = () => converting.promise;
  const state = mountProvider({ server });
  try {
    state.launch({ files: [{ getFile: async () => new File([], "A.docx") }] });
    await flush();
    assert.equal(server.hasDocument(), false);
    assert.equal(state.navigations.length, 0);
    converting.resolve({ output: new Uint8Array([65]), media: {} });
    await flush();
    assert.equal(server.getDocument().title, "A.docx");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([65]));
    assert.deepEqual(state.navigations, [{ to: "/editor", replace: true }]);
  } finally { state.cleanup(); closeServer(server); }
});

test("a newer document invalidates a late conversion even without cancelling its signal", async () => {
  const server = new EditorServer();
  const converting = deferred();
  globalThis.__pwaTest.convert = () => converting.promise;
  const oldOpen = server.open(new File([], "A.docx"), { signal: new AbortController().signal });
  const superseded = assert.rejects(oldOpen, { name: "AbortError" });
  try {
    await flush();
    await server.open(new File([new Uint8Array([66])], "B.pdf"));
    converting.resolve({ output: new Uint8Array([65]), media: { "A.png": new Uint8Array([65]) } });
    await superseded;
    assert.equal(server.getDocument().title, "B.pdf");
    assert.deepEqual(server.fsMap.get("Editor.bin"), new Uint8Array([66]));
    assert.equal(server.fsMap.has("media/A.png"), false);
  } finally { closeServer(server); }
});
