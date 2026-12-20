// Editor versions (src/utils/editor/versions.ts): a document is edited with
// one version, whose x2t build converts it; a draft keeps its version.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-versions-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

async function bundle(entry, name, stubs = {}) {
  const result = await build({
    entryPoints: [entry], bundle: true, format: "esm", write: false,
    define: { "import.meta.env.VITE_APP_ROOT": "undefined" },
    plugins: [{ name: "stubs", setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => (path in stubs ? { path, namespace: "stub" } : undefined));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({ contents: stubs[path] }));
    } }],
  });
  const file = path.join(temporaryDir, name);
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

// The server with two versions, a converter that records which x2t it uses,
// and one stored draft
const t = (globalThis.__versionsTest = { used: [], converted: [], draft: null, failConvert: false, written: [] });
const { EditorServer } = await bundle("src/utils/editor/server.ts", "server.mjs", {
  "./versions": `
    const V = [{ id: "9.3", root: "/v9", x2t: "/x2t-9/" }, { id: "10.0", root: "/v10", x2t: "/x2t-10/" }];
    let active = V[0], preferred = "10.0";
    export const getEditorVersion = (id) => V.find((v) => v.id === id) ?? V[0];
    export const getPreferredEditorVersion = () => getEditorVersion(preferred);
    export const getActiveEditorVersion = () => active;
    export const setActiveEditorVersion = (v) => { active = v; };`,
  "./x2t": `export const converter = {
    use(base) { globalThis.__versionsTest.used.push(base); },
    convert: async (params) => {
      globalThis.__versionsTest.converted.push(params.fileFrom);
      if (globalThis.__versionsTest.failConvert) throw new Error("conversion failed");
      return { output: new Uint8Array([7]), media: {} };
    },
  };`,
  "./drafts": `
    export const loadDraft = async () => globalThis.__versionsTest.draft;
    export const hasUnsavedEdits = (m) => (m.revision ?? 0) > (m.saved?.revision ?? 0);
    export const addDraftFile = async () => {}; export const saveDraftView = async () => {};
    export const writeDraft = async (id, getState) => { globalThis.__versionsTest.written.push(getState()); return true; };
    export const writeDraftChanges = async () => {};
    export const markDraftSaved = async () => {}; export const saveDraftSnapshot = async () => true;`,
});

const versions = await bundle("src/utils/editor/versions.ts", "versions.mjs");

test("versions: the default for none, or for one this build no longer has", () => {
  assert.equal(versions.DEFAULT_EDITOR_VERSION, "9.3");
  const v93 = versions.getEditorVersion("9.3");
  assert.deepEqual(v93, {
    id: "9.3", root: "/v9.3.0.24-2-cf", roots: { cf: "/v9.3.0.24-2-cf", eo: "/v9.3.0.24-2-eo" },
    assets: "v9.3.0.24-1", x2t: "/x2t-3/",
  });
  assert.equal(versions.getEditorVersion(undefined), v93, "drafts from before versions were recorded");
  assert.equal(versions.getEditorVersion("8.0"), v93);
  assert.equal(versions.getPreferredEditorVersion(), v93);
});

test("versions: each site's CDN picks the pages; one a version lacks falls back to cf", async () => {
  const load = async (host, chosen) => {
    globalThis.location = { hostname: host };
    globalThis.localStorage = { getItem: () => chosen ?? null };
    try {
      const file = path.join(temporaryDir, "versions.mjs");
      const module = await import(pathToFileURL(file).href + "?" + host + (chosen ?? ""));
      return Object.assign({ cdn: module.getSiteCdn() }, module);
    } finally {
      delete globalThis.location;
      delete globalThis.localStorage;
    }
  };
  const apac = await load("o.ziziyi.com");
  assert.equal(apac.cdn, "eo");
  assert.equal(apac.getEditorVersion("9.3").root, "/v9.3.0.24-2-eo");
  assert.equal(apac.getEditorVersion("10.0").root, "/v10.0.0.169-1-eo");
  const main = await load("office.ziziyi.com");
  assert.equal(main.getEditorVersion("9.3").root, "/v9.3.0.24-2-cf");
  const chosen = await load("office.ziziyi.com", "eo");
  assert.equal(chosen.getEditorVersion("9.3").root, "/v9.3.0.24-2-eo", "localStorage office-editor-cdn");
});

beforeEach(() => {
  t.used = [];
  t.converted = [];
  t.failConvert = false;
});

function draft(editorVersion) {
  return {
    meta: { id: "d1", title: "a.docx", fileType: "docx", base: "", editorVersion, revision: 1 },
    files: new Map([["Editor.bin", new Uint8Array([1])]]),
    changes: ["c1"],
  };
}

test("a new document opens with the preferred version and its x2t", async () => {
  const server = new EditorServer();
  await server.open(new File(["x"], "a.docx"), { signal: new AbortController().signal });
  assert.equal(server.getEditorVersion().id, "10.0");
  assert.equal(t.used.at(-1), "/x2t-10/");
  assert.equal(server.liveDraftState().editorVersion, "10.0", "stored with the draft");
});

test("a draft opens with the version that recorded it; one from before versions with 9.3", async () => {
  const server = new EditorServer();
  t.draft = draft("10.0");
  await server.openDraft("d1");
  assert.equal(server.getEditorVersion().id, "10.0");

  const other = new EditorServer();
  t.draft = { ...draft(undefined), meta: { ...draft(undefined).meta, id: "d2" } };
  await other.openDraft("d2");
  assert.equal(other.getEditorVersion().id, "9.3");
  assert.equal(t.used.at(-1), "/x2t-9/");
});

test("a draft with no edits since its last Ctrl+S opens with the chosen version, from that file", async () => {
  const withSnapshot = (revision, snapshotRevision) => ({
    ...draft("9.3"),
    meta: { ...draft("9.3").meta, revision, saved: { revision: 1, at: 1 }, snapshot: { revision: snapshotRevision, ext: "docx" } },
    snapshot: new Blob(["docx bytes"]),
  });
  t.written = [];
  const server = new EditorServer();
  server.persist = true;
  t.draft = withSnapshot(3, 3);
  const opened = await server.openDraft("d1");
  assert.equal(opened.changes, 0, "nothing to replay");
  assert.equal(server.getEditorVersion().id, "10.0");
  assert.equal(t.used.at(-1), "/x2t-10/");
  assert.equal(t.converted.at(-1), "doc.docx", "converted from the snapshot");
  const state = server.liveDraftState();
  assert.deepEqual([state.title, state.revision, state.saved.revision, state.changes.length], ["a.docx", 3, 1, 0], "the same document");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(t.written.at(-1)?.editorVersion, "10.0", "rewritten with the new version");

  // Edits since the snapshot: replayed by the version that recorded them
  const edited = new EditorServer();
  t.draft = { ...withSnapshot(4, 3), meta: { ...withSnapshot(4, 3).meta, id: "d2" } };
  assert.equal((await edited.openDraft("d2")).changes, 1);
  assert.equal(edited.getEditorVersion().id, "9.3");

  // The snapshot fails to convert: the draft as it is
  const failing = new EditorServer();
  t.draft = { ...withSnapshot(3, 3), meta: { ...withSnapshot(3, 3).meta, id: "d3" } };
  t.failConvert = true;
  assert.equal((await failing.openDraft("d3")).changes, 1);
  assert.equal(failing.getEditorVersion().id, "9.3");
});

test("a file that fails to open leaves the current document's x2t in use", async () => {
  const server = new EditorServer();
  t.draft = draft("9.3");
  await server.openDraft("d1");
  t.used = [];
  t.failConvert = true;
  await assert.rejects(server.open(new File(["x"], "b.docx"), { signal: new AbortController().signal }));
  assert.deepEqual(t.used, ["/x2t-10/", "/x2t-9/"], "converted with 10.0's, then back to 9.3's");
  assert.equal(server.getEditorVersion().id, "9.3");
});

test("x2t: switching builds lets started conversions finish on the earlier worker", async () => {
  const workers = [];
  globalThis.Worker = class {
    constructor() { this.posted = []; this.terminated = false; workers.push(this); }
    postMessage(message) { this.posted.push(message); }
    terminate() { this.terminated = true; }
  };
  try {
    const { X2tConverter } = await bundle("src/utils/editor/x2t.ts", "x2t.mjs", {
      "./versions": `export const getPreferredEditorVersion = () => ({ x2t: "/x2t-9/" });`,
    });
    // The module's own default converter made one already
    workers.length = 0;
    const converter = new X2tConverter("/x2t-9/");
    const [first] = workers;
    assert.deepEqual(first.posted[0], { type: "init", payload: { base: "/x2t-9/" } });

    const pending = converter.convert({ data: new ArrayBuffer(1), fileFrom: "a.docx", fileTo: "Editor.bin", formatFrom: 65, formatTo: 8192 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { id } = first.posted.find((m) => m.type === "convert");

    converter.use("/x2t-10/");
    const second = workers[1];
    assert.deepEqual(second.posted[0], { type: "init", payload: { base: "/x2t-10/" } });
    assert.equal(first.terminated, false, "still converting");

    first.onmessage({ data: { id, type: "result", payload: { output: new Uint8Array([1]) } } });
    await pending;
    assert.equal(first.terminated, true, "done: terminated");
    assert.equal(second.terminated, false);
    converter.use("/x2t-10/");
    assert.equal(workers.length, 2, "same build: no new worker");
  } finally {
    delete globalThis.Worker;
  }
});
