// Opening a local file that has a draft continues the draft
// (src/utils/editor/open-file.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-open-file-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

globalThis.__openTest = { drafts: [], deleted: [], fail: false };
const stubs = {
  "./drafts": `
    const t = globalThis.__openTest;
    export const hasUnsavedEdits = (meta) => (meta.revision ?? 0) > (meta.saved?.revision ?? 0);
    export const listDrafts = async () => { if (t.fail) throw new Error("no IndexedDB"); return t.drafts; };
    export const deleteDraft = async (id) => { t.deleted.push(id); };`,
  "./versions": `
    export const getEditorVersion = (id) => ({ id: id || "9.3" });
    export const getPreferredEditorVersion = () => ({ id: globalThis.__openTest.chosen ?? "9.3" });`,
};
const result = await build({
  entryPoints: ["src/utils/editor/open-file.ts"], bundle: true, format: "esm", write: false,
  plugins: [{ name: "stubs", setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path }) => (path in stubs ? { path, namespace: "stub" } : undefined));
    builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({ contents: stubs[path] }));
  } }],
});
const file = path.join(temporaryDir, "open-file.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { chooseDraft, openLocalFile } = await import(pathToFileURL(file).href);

// A file on disk, and handles that know whether they point at it
function diskFile(name = "report.docx", { lastModified = 1000, content = "abc" } = {}) {
  return new File([content], name, { lastModified });
}
function handleFor(entry) {
  return { kind: "file", name: entry, isSameEntry: async (other) => other.entry === entry, entry };
}
const version = (f) => `${f.lastModified}:${f.size}`;
function draft(id, { revision = 1, saved, location, source } = {}) {
  return { id, revision, saved: saved === undefined ? undefined : { revision: saved, at: 1 }, location, source };
}
const local = (entry, v) => ({ kind: "local", handle: handleFor(entry), name: entry, version: v });

test("no draft for the file: open it", async () => {
  const f = diskFile();
  assert.deepEqual(await chooseDraft([], f, handleFor("A")), { action: "open" });
  assert.deepEqual(
    await chooseDraft([draft("x", { location: local("B", version(f)) })], f, handleFor("A")),
    { action: "open" },
  );
});

test("the same file (handle): unsaved edits are continued", async () => {
  const f = diskFile();
  const d = draft("d", { revision: 3, saved: 1, location: local("A", version(f)) });
  assert.deepEqual(await chooseDraft([d], f, handleFor("A")), { action: "continue", id: "d", notice: "continued" });
});

test("unsaved edits and a file changed elsewhere: continued, with a warning", async () => {
  const f = diskFile("report.docx", { lastModified: 2000 });
  const d = draft("d", { revision: 3, saved: 1, location: local("A", "1000:3") });
  assert.deepEqual(await chooseDraft([d], f, handleFor("A")), { action: "continue", id: "d", notice: "file-changed" });
});

test("all edits saved: continued if the file is unchanged, replaced if it changed", async () => {
  const f = diskFile();
  const same = draft("d", { revision: 2, saved: 2, location: local("A", version(f)) });
  assert.deepEqual(await chooseDraft([same], f, handleFor("A")), { action: "continue", id: "d", notice: null });
  const older = draft("d", { revision: 2, saved: 2, location: local("A", "500:3") });
  assert.deepEqual(await chooseDraft([older], f, handleFor("A")), { action: "replace", id: "d" });
});

test("all edits saved, made with another editor version: replaced, opened with the chosen one", async () => {
  const f = diskFile();
  const v9 = draft("d", { revision: 2, saved: 2, location: local("A", version(f)) });
  assert.deepEqual(await chooseDraft([v9], f, handleFor("A"), "10.0"), { action: "replace", id: "d" });
  const v10 = { ...v9, editorVersion: "10.0" };
  assert.deepEqual(await chooseDraft([v10], f, handleFor("A"), "10.0"), { action: "continue", id: "d", notice: null });
  // The settings' choice by default
  globalThis.__openTest.chosen = "10.0";
  try {
    assert.deepEqual(await chooseDraft([v9], f, handleFor("A")), { action: "replace", id: "d" });
  } finally {
    delete globalThis.__openTest.chosen;
  }
  // Unsaved edits stay with the version that recorded them
  const unsaved = draft("d", { revision: 3, saved: 2, location: local("A", version(f)) });
  assert.deepEqual(await chooseDraft([unsaved], f, handleFor("A"), "10.0"), { action: "continue", id: "d", notice: "continued" });
});

test("without a handle: matched by name, size and time, only for a draft never saved to a file", async () => {
  const f = diskFile();
  const unsaved = draft("u", { source: { name: "report.docx", version: version(f) } });
  assert.deepEqual(await chooseDraft([unsaved], f), { action: "continue", id: "u", notice: "continued" });

  const otherVersion = draft("v", { source: { name: "report.docx", version: "1:3" } });
  assert.deepEqual(await chooseDraft([otherVersion], f), { action: "open" });

  // Saved elsewhere (e.g. as a copy): it belongs to that file now
  const savedAs = draft("s", {
    revision: 2, saved: 2,
    source: { name: "report.docx", version: version(f) },
    location: local("copy.docx", "9:3"),
  });
  assert.deepEqual(await chooseDraft([savedAs], f), { action: "open" });
});

test("the most recent matching draft is used", async () => {
  const f = diskFile();
  const drafts = [
    draft("newer", { revision: 5, saved: 1, location: local("A", version(f)) }),
    draft("older", { revision: 2, saved: 1, location: local("A", version(f)) }),
  ];
  assert.equal((await chooseDraft(drafts, f, handleFor("A"))).id, "newer");
});

function fakeServer() {
  const opened = [];
  return { opened, openNotice: null, open: async (f, options) => { opened.push([f.name, options.handle?.entry]); } };
}

test("openLocalFile: continue returns the draft id; replace removes it and opens the file", async () => {
  const f = diskFile();
  const t = globalThis.__openTest;
  t.deleted = [];
  t.drafts = [draft("d", { revision: 3, saved: 1, location: local("A", version(f)) })];
  const server = fakeServer();
  assert.equal(await openLocalFile(server, f, { handle: handleFor("A") }), "d");
  assert.deepEqual(server.opened, []);
  assert.deepEqual(server.openNotice, { kind: "continued", name: "report.docx" });

  t.drafts = [draft("d", { revision: 2, saved: 2, location: local("A", "500:3") })];
  const replacing = fakeServer();
  assert.equal(await openLocalFile(replacing, f, { handle: handleFor("A") }), null);
  assert.deepEqual(t.deleted, ["d"]);
  assert.deepEqual(replacing.opened, [["report.docx", "A"]]);
});

test("openLocalFile opens the file when drafts can't be read", async () => {
  const t = globalThis.__openTest;
  t.fail = true;
  try {
    const server = fakeServer();
    assert.equal(await openLocalFile(server, diskFile()), null);
    assert.deepEqual(server.opened, [["report.docx", undefined]]);
  } finally {
    t.fail = false;
  }
});
