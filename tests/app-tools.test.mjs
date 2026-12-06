// office_open_document (src/utils/app-tools.ts), with a fake router/editor.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-app-tools-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const opened = [];
globalThis.__appToolsTest = { open: async (file) => opened.push(file.name) };
const result = await build({
  entryPoints: ["src/utils/app-tools.ts"], bundle: true, format: "esm", write: false,
  plugins: [{
    name: "stub-session",
    setup(b) {
      b.onResolve({ filter: /editor\/session$/ }, () => ({ path: "session", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export const getEditorServer = () => ({ open: (f) => globalThis.__appToolsTest.open(f) });",
      }));
    },
  }],
});
const file = path.join(temporaryDir, "app-tools.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { createAppTools, notifyDocumentReady, notifyDocumentClosed } = await import(pathToFileURL(file).href);

globalThis.location = { pathname: "/" };

/** Fake router: navigating to /editor "loads" a document shortly after. */
function fakeNavigate(log) {
  return async (options) => {
    log.push(options);
    globalThis.location.pathname = options.to;
    if (options.to === "/editor") {
      setTimeout(() => notifyDocumentReady({ title: "Doc", documentType: options.search?.new === "xlsx" ? "cell" : "word" }, () => false), 5);
    }
  };
}

const run = async (navigate, input) => {
  const [tool] = createAppTools(navigate);
  const r = await tool.execute(input);
  return { error: r.isError === true, body: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};

test("creates a new document and waits until it is loaded", async () => {
  notifyDocumentClosed();
  const log = [];
  const r = await run(fakeNavigate(log), { create: "xlsx" });
  assert.equal(r.error, false);
  assert.equal(r.body.editor, "cell");
  assert.deepEqual(log.at(-1), { to: "/editor", search: { new: "xlsx" } });
});

test("leaves an open editor first so a new one mounts", async () => {
  globalThis.location.pathname = "/editor";
  const log = [];
  await run(fakeNavigate(log), { create: "docx" });
  assert.deepEqual(log[0], { to: "/", replace: true });
});

test("refuses to replace a document with unsaved changes unless asked", async () => {
  notifyDocumentReady({ title: "Draft.docx", documentType: "word" }, () => true);
  const log = [];
  const refused = await run(fakeNavigate(log), { create: "pptx" });
  assert.equal(refused.error, true);
  assert.match(refused.body, /Draft\.docx" has unsaved changes/);
  assert.equal(log.length, 0);
  const forced = await run(fakeNavigate(log), { create: "pptx", discardChanges: true });
  assert.equal(forced.error, false);
});

test("opens a URL by downloading it in the page, else via the extension", async () => {
  notifyDocumentClosed();
  globalThis.fetch = async (url) =>
    url.includes("cors") ? new Response("PK", { status: 200 }) : Promise.reject(new TypeError("CORS"));
  const log = [];
  const direct = await run(fakeNavigate(log), { url: "https://cors.example.com/files/Report%20Q1.docx" });
  assert.equal(direct.error, false);
  assert.equal(opened.at(-1), "Report Q1.docx");
  assert.deepEqual(log.at(-1), { to: "/editor" });
  await run(fakeNavigate(log), { url: "https://private.example.com/a.xlsx" });
  assert.deepEqual(log.at(-1), { to: "/editor", search: { url: "https://private.example.com/a.xlsx", fileName: "a.xlsx" } });
});

test("validates input", async () => {
  for (const input of [{}, { create: "docx", url: "https://x/y.docx" }, { create: "odt" }, { url: "ftp://x/y" }]) {
    assert.equal((await run(fakeNavigate([]), input)).error, true, JSON.stringify(input));
  }
});
