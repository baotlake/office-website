// Saving to a file (src/utils/editor/save.ts) and how the server tells a
// save from a download or a print (src/utils/editor/server.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-save-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

async function bundle(entry, name, stubs = {}) {
  const result = await build({
    entryPoints: [entry], bundle: true, format: "esm", write: false,
    define: { "import.meta.env.VITE_APP_ROOT": '"/v1"' },
    plugins: [{ name: "stubs", setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path }) => (path in stubs ? { path, namespace: "stub" } : undefined));
      builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({ contents: stubs[path] }));
    } }],
  });
  const file = path.join(temporaryDir, name);
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const { createSaver } = await bundle("src/utils/editor/save.ts", "save.mjs");
globalThis.__saveTest = { converted: [] };
const { EditorServer } = await bundle("src/utils/editor/server.ts", "server.mjs", {
  "./x2t": `export const converter = { use() {}, convert: async (params) => {
    globalThis.__saveTest.converted.push(params.fileTo);
    return { output: new Uint8Array([7, 7, 7]) };
  } };`,
});

const tick = () => new Promise((resolve) => setImmediate(resolve));

function securityError() {
  return new DOMException("User activation is required", "SecurityError");
}

function fakeHandle(name, { content = "old", lastModified = 1, permission = "granted", grant = "granted" } = {}) {
  const handle = {
    name,
    content,
    lastModified,
    writes: [],
    permissionRequests: 0,
    async queryPermission() { return permission; },
    async requestPermission() {
      handle.permissionRequests++;
      if (grant instanceof Error) throw grant;
      permission = grant;
      return grant;
    },
    async getFile() {
      if (handle.missing) throw new DOMException("gone", "NotFoundError");
      return new File([handle.content], name, { lastModified: handle.lastModified });
    },
    async createWritable() {
      let written = "";
      return {
        async write(blob) { written = await blob.text(); },
        async close() { handle.content = written; handle.lastModified++; handle.writes.push(written); },
        async abort() {},
      };
    },
  };
  return handle;
}

function fakeUi(answers = {}) {
  const log = [];
  let download = null;
  return {
    log,
    download: () => download?.(),
    ui: {
      async ask(question, name) {
        log.push(`ask ${question} ${name}`);
        const answer = answers[question];
        return typeof answer === "function" ? answer() : answer ?? "no";
      },
      saved(name) { log.push(`saved ${name}`); },
      kept(name, start) { log.push(`kept ${name}`); download = start; },
      failed(name, error) { log.push(`failed ${name} ${error?.message ?? ""}`.trim()); },
    },
  };
}

function request(location, { name = "report.docx", ext = "docx", data = "new" } = {}) {
  return { name, ext, location, data: Promise.resolve(data === null ? null : new Blob([data])) };
}

const local = (handle, version = "1:3") => ({ kind: "local", handle, name: handle.name, version });

test("writes back to the opened file and returns its new version", async () => {
  const handle = fakeHandle("report.docx");
  const { ui, log } = fakeUi();
  const save = createSaver(ui, { win: {}, download: () => assert.fail("no download") });
  const result = await save(request(local(handle)));
  assert.deepEqual(handle.writes, ["new"]);
  assert.deepEqual(log, ["saved report.docx"]);
  assert.equal(result.handle, handle);
  assert.equal(result.version, "2:3");
});

test("asks for write permission from a click when the key press can't", async () => {
  const handle = fakeHandle("report.docx", { permission: "prompt", grant: securityError() });
  const { ui, log } = fakeUi({
    permission: () => {
      handle.requestPermission = async () => "granted"; // the click gives user activation
      return "yes";
    },
  });
  const save = createSaver(ui, { win: {}, download: () => {} });
  await save(request(local(handle)));
  assert.deepEqual(log, ["ask permission report.docx", "saved report.docx"]);
  assert.deepEqual(handle.writes, ["new"]);
});

test("declining the permission keeps the edits in the draft", async () => {
  const handle = fakeHandle("report.docx", { permission: "prompt", grant: securityError() });
  const downloads = [];
  const { ui, log, download } = fakeUi({ permission: "no" });
  const save = createSaver(ui, { win: {}, download: (blob, name) => downloads.push(name) });
  assert.equal(await save(request(local(handle))), null);
  assert.deepEqual(log, ["ask permission report.docx", "kept report.docx"]);
  download();
  await tick();
  assert.deepEqual(downloads, ["report.docx"], "the toast offers a download");
  assert.deepEqual(handle.writes, []);
});

test("a file changed elsewhere is not overwritten without asking", async () => {
  const handle = fakeHandle("report.docx", { lastModified: 5 });
  const kept = fakeUi({ conflict: "no" });
  assert.equal(await createSaver(kept.ui, { win: {}, download: () => {} })(request(local(handle))), null);
  assert.deepEqual(kept.log, ["ask conflict report.docx", "kept report.docx"]);
  assert.deepEqual(handle.writes, []);

  const overwrite = fakeUi({ conflict: "yes" });
  await createSaver(overwrite.ui, { win: {}, download: () => {} })(request(local(handle)));
  assert.deepEqual(handle.writes, ["new"]);

  const copy = fakeHandle("report (copy).docx");
  const saveAs = fakeUi({ conflict: "save-as" });
  const picked = [];
  const win = { showSaveFilePicker: async (options) => { picked.push(options.suggestedName); return copy; } };
  const result = await createSaver(saveAs.ui, { win, download: () => {} })(request(local(handle, "1:3")));
  assert.deepEqual(picked, ["report.docx"]);
  assert.equal(result.handle, copy);
  assert.deepEqual(copy.writes, ["new"]);
});

test("without a file of that format, asks where to save (from a click if needed)", async () => {
  const legacy = fakeHandle("old.doc");
  const target = fakeHandle("old.docx");
  let activated = false;
  const win = {
    showSaveFilePicker: async (options) => {
      if (!activated) throw securityError();
      assert.equal(options.suggestedName, "old.docx");
      assert.deepEqual(Object.values(options.types[0].accept), [[".docx"]]);
      return target;
    },
  };
  const { ui, log } = fakeUi({ pick: () => { activated = true; return "yes"; } });
  const result = await createSaver(ui, { win, download: () => {} })(
    request(local(legacy), { name: "old.docx" }),
  );
  assert.deepEqual(log, ["ask pick old.docx", "saved old.docx"]);
  assert.deepEqual(legacy.writes, [], "a .doc is not overwritten with docx");
  assert.equal(result.handle, target);
});

test("a cancelled picker, a browser without one, or a moved file", async () => {
  const cancelled = fakeUi();
  const win = { showSaveFilePicker: async () => { throw new DOMException("cancelled", "AbortError"); } };
  assert.equal(await createSaver(cancelled.ui, { win, download: () => {} })(request(null)), null);
  assert.deepEqual(cancelled.log, ["kept report.docx"]);

  const noApi = fakeUi();
  assert.equal(await createSaver(noApi.ui, { win: {}, download: () => {} })(request(null)), null);
  assert.deepEqual(noApi.log, ["kept report.docx"]);

  const moved = fakeHandle("report.docx");
  moved.missing = true;
  const elsewhere = fakeHandle("report.docx");
  const movedUi = fakeUi();
  const result = await createSaver(movedUi.ui, {
    win: { showSaveFilePicker: async () => elsewhere },
    download: () => {},
  })(request(local(moved)));
  assert.equal(result.handle, elsewhere);
});

test("a failed conversion or write is reported and saves nothing", async () => {
  const handle = fakeHandle("report.docx");
  const { ui, log } = fakeUi();
  assert.equal(await createSaver(ui, { win: {}, download: () => {} })(request(local(handle), { data: null })), null);
  assert.match(log[0], /^failed report.docx/);

  const broken = fakeHandle("report.docx");
  broken.createWritable = async () => ({
    async write() { throw new Error("disk full"); },
    async close() {},
    async abort() {},
  });
  const failing = fakeUi();
  assert.equal(await createSaver(failing.ui, { win: {}, download: () => {} })(request(local(broken))), null);
  assert.deepEqual(failing.log, ["failed report.docx disk full"]);
});

// The server: which exports are saves

function setUpServer() {
  const server = new EditorServer();
  server.socket = { server: { emit() {} } };
  const downloads = [];
  globalThis.document = { createElement: () => ({ click() { downloads.push(this.download); } }) };
  return { server, downloads };
}

function exportRequest(server, { c = "save", title = "report.docx", outputformat = 65 } = {}) {
  const cmd = { c, id: server.id, outputformat, title, nobase64: true, savetype: 3 };
  const url = `http://localhost/v1/downloadas/${server.id}?cmd=${encodeURIComponent(JSON.stringify(cmd))}`;
  return server.handleRequest(new Request(url, { method: "POST", body: new Uint8Array([1]) }));
}

test("Ctrl+S (an unmarked export) goes to the save handler, not a download", async () => {
  const { server, downloads } = setUpServer();
  const handle = fakeHandle("report.docx");
  await server.open(new File(["x"], "report.docx"), { handle });
  const requests = [];
  let finish;
  server.saveHandler = (saveRequest) => {
    requests.push(saveRequest);
    return new Promise((resolve) => (finish = resolve));
  };
  server.applyChanges(null, ["edit"]);
  assert.equal(server.getSaveState().unsaved, true);

  const response = await exportRequest(server);
  assert.equal((await response.json()).status, "ok");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].name, "report.docx");
  assert.equal(requests[0].ext, "docx");
  assert.equal(requests[0].location.handle, handle);
  assert.equal((await requests[0].data).size, 3);
  assert.deepEqual(downloads, []);

  // An edit while the user answers a prompt: the file has the older revision
  server.applyChanges(null, ["edit 2"]);
  finish({ kind: "local", handle, name: "report.docx", version: "2:3" });
  await tick();
  assert.equal(server.getSaveState().unsaved, true);

  // The next Ctrl+S saves the later revision
  await exportRequest(server);
  assert.equal(requests.length, 2);
});

test("a save that wrote the file marks the document saved until the next edit", async () => {
  const { server } = setUpServer();
  await server.open(new File(["x"], "report.docx"));
  const states = [];
  server.onSaveStateChange = () => states.push(server.getSaveState().unsaved);
  const target = fakeHandle("report.docx");
  server.saveHandler = async () => ({ kind: "local", handle: target, name: "report.docx", version: "2:3" });
  assert.equal(server.getSaveState().unsaved, false, "nothing edited yet");
  server.applyChanges(null, ["edit"]);
  await exportRequest(server);
  await tick();
  assert.equal(server.getSaveState().unsaved, false);
  assert.equal(server.getSaveState().location.handle, target);
  server.applyChanges(null, ["edit 2"]);
  assert.equal(server.getSaveState().unsaved, true);
  // Edited, saved, edited again
  assert.deepEqual(states, [true, false, true]);
});

test("File → Download as and print are not saves; without a handler, saving downloads", async () => {
  const { server, downloads } = setUpServer();
  await server.open(new File(["x"], "report.docx"));
  const saves = [];
  server.saveHandler = async (saveRequest) => { saves.push(saveRequest.name); return null; };

  server.expectDownload();
  await exportRequest(server);
  assert.deepEqual(downloads, ["report.docx"]);

  server.expectDownload();
  await exportRequest(server, { title: "report.odt", outputformat: 67 });
  assert.deepEqual(downloads, ["report.docx", "report.odt"]);
  assert.deepEqual(saves, []);

  // The mark is used once: the next export is a save again
  await exportRequest(server);
  assert.deepEqual(saves, ["report.docx"]);

  server.saveHandler = null;
  await exportRequest(server);
  assert.deepEqual(downloads, ["report.docx", "report.odt", "report.docx"]);
});

test("a failed conversion fails the save request instead of leaving it waiting", async () => {
  const { server } = setUpServer();
  await server.open(new File(["x"], "report.docx"));
  let data;
  server.saveHandler = async (saveRequest) => { data = saveRequest.data; return null; };
  const convert = globalThis.__saveTest.converted;
  const original = convert.push;
  convert.push = () => { throw new Error("x2t crashed"); };
  try {
    await assert.rejects(exportRequest(server));
  } finally {
    convert.push = original;
  }
  assert.equal(await data, null);
});

test("the spreadsheet editor's macro bookkeeping after a save does not unsave the document", async () => {
  const { server } = setUpServer();
  await server.open(new File(["x"], "sheet.xlsx"));
  await server.loadPromise; // the editor edits only a loaded document
  server.saveHandler = async () => ({ kind: "local", handle: fakeHandle("sheet.xlsx"), name: "sheet.xlsx" });
  const change = (bytes) => `${bytes.length};${btoa(bytes)}`;
  const marker = change("\n\0\0\0\x01O\0\0\0\xff\0\0\0\0");
  const macros = change("v\r\0\0\x01Q" + [..."{\"macrosArray\":[]}"].map((c) => c + "\0").join(""));
  const cellEdit = change("O\0\0\0\x01O\x10\x01\x02\0\0\x007\0\x01\x02\0\0\0\x10\0\0\0\x02\0\0\0\x10");

  server.applyChanges(null, [marker, cellEdit]);
  await exportRequest(server, { title: "sheet.xlsx", outputformat: 257 });
  await tick();
  assert.equal(server.getSaveState().unsaved, false);
  server.applyChanges(null, [marker, macros]);
  assert.equal(server.getSaveState().unsaved, false, "bookkeeping");
  server.applyChanges(null, [marker, cellEdit]);
  assert.equal(server.getSaveState().unsaved, true, "a real edit");
  assert.equal(server.changes.length, 6, "all are kept for the draft");
});

test("a second save waits for the first and goes where the first one saved", async () => {
  const { server } = setUpServer();
  await server.open(new File(["x"], "report.docx"));
  const picked = fakeHandle("report.docx");
  const seen = [];
  let finishFirst;
  server.saveHandler = (saveRequest) => {
    seen.push(saveRequest.location?.name ?? null);
    if (seen.length === 1) return new Promise((resolve) => (finishFirst = resolve));
    return Promise.resolve(saveRequest.location);
  };
  await exportRequest(server);
  await exportRequest(server);
  await tick();
  assert.deepEqual(seen, [null], "the second waits");
  finishFirst({ kind: "local", handle: picked, name: "picked.docx" });
  await tick();
  await tick();
  assert.deepEqual(seen, [null, "picked.docx"]);
});

test("saved under another name: the document and the editor take that name", async () => {
  const { server } = setUpServer();
  const sent = [];
  server.socket = { server: { emit: (_type, message) => sent.push(message) } };
  await server.open(new File(["x"], "old.doc"));
  server.saveHandler = async () => ({ kind: "local", handle: fakeHandle("Budget 2027.docx"), name: "Budget 2027.docx" });
  await exportRequest(server, { title: "old.doc" });
  await tick();
  assert.equal(server.getDocument().title, "Budget 2027.docx");
  assert.equal(server.getDocument().fileType, "docx", "a .doc saved as .docx");
  assert.deepEqual(sent.filter((m) => m.type === "meta"), [{ type: "meta", messages: { title: "Budget 2027.docx" } }]);

  // Saved again to the same file: no rename
  server.saveHandler = async (r) => r.location;
  await exportRequest(server, { title: "Budget 2027.docx" });
  await tick();
  assert.equal(sent.filter((m) => m.type === "meta").length, 1);
});
