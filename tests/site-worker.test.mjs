// Registering the site's service worker (src/utils/site-worker.ts): what goes
// in its URL.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-site-worker-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));
const stubs = {
  "./editor/extension-assets": `export const EXTENSION_ASSETS_SWITCH = "office-extension-assets"; export const getExtensionAssets = () => ({});`,
  "./editor/versions": `export const listEditorVersions = () => [
    { id: "9.3", root: "/v9.3.0.24-2-cf", roots: { cf: "/v9.3.0.24-2-cf", eo: "/v9.3.0.24-2-eo" }, assets: "v9.3.0.24-1", x2t: "/x2t-3/" },
    { id: "10.0", root: "/v10.0.0.169-1-cf", roots: { cf: "/v10.0.0.169-1-cf", eo: "/v10.0.0.169-1-eo" }, assets: "v10.0.0.169-1", x2t: "/x2t-3/" }];`,
};
const result = await build({
  entryPoints: ["src/utils/site-worker.ts"], bundle: true, format: "esm", write: false,
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /.*/ }, ({ path: p }) => (p in stubs ? { path: p, namespace: "stub" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stub" }, ({ path: p }) => ({ contents: stubs[p], loader: "js" }));
  } }],
});
const file = path.join(temporaryDir, "site-worker.mjs");
writeFileSync(file, result.outputFiles[0].text);
const sw = await import(pathToFileURL(file).href);

const A = { "x2t-3": "chrome-extension://abc/x2t-3/", "v9.3.0.24-1": "chrome-extension://abc/v9.3.0.24-1/" };

test("the same folders give the same URL, whatever their order", () => {
  const reversed = Object.fromEntries(Object.entries(A).reverse());
  assert.equal(sw.workerUrl(A), sw.workerUrl(reversed));
  assert.deepEqual(sw.foldersInUrl("https://site.example" + sw.workerUrl(A)), {
    "v9.3.0.24-1": A["v9.3.0.24-1"], "x2t-3": A["x2t-3"],
  });
  assert.equal(sw.workerUrl({}), "/sw.js");
  assert.deepEqual(sw.foldersInUrl("https://site.example/sw.js"), {});
});

test("a page without the extension's tag keeps the registered folders a few times", () => {
  let missing = 0;
  for (let load = 1; load < sw.MISSING_LIMIT; load++) {
    const choice = sw.chooseFolders({}, A, missing, false);
    assert.deepEqual(choice.folders, A, `page load ${load}`);
    missing = choice.missing;
  }
  assert.deepEqual(sw.chooseFolders({}, A, missing, false), { folders: {}, missing: 0 });
});

test("the tag seen again resets the count; the switch drops the folders at once", () => {
  assert.deepEqual(sw.chooseFolders(A, A, 2, false), { folders: A, missing: 0 });
  assert.deepEqual(sw.chooseFolders({}, A, 0, true), { folders: {}, missing: 0 });
  assert.deepEqual(sw.chooseFolders({}, null, 0, false), { folders: {}, missing: 0 });
});

test("caches kept: every version's site folders (each CDN's), CDN folder and x2t", () => {
  assert.deepEqual(sw.keptFolders().sort(), ["v10.0.0.169-1", "v10.0.0.169-1-cf", "v10.0.0.169-1-eo", "v9.3.0.24-1", "v9.3.0.24-2-cf", "v9.3.0.24-2-eo", "x2t-3"]);
});

test("ready: a page the worker handles doesn't wait for registering; otherwise one deadline", async () => {
  // Registering never finishes (seen in Chromium on a page the worker handles)
  const container = {
    controller: { scriptURL: "https://site.example/sw.js?ext=x" },
    getRegistrations: () => new Promise(() => {}),
    register: () => new Promise(() => {}),
    ready: new Promise(() => {}),
  };
  const saved = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { serviceWorker: container }, configurable: true });
  try {
    let start = Date.now();
    assert.equal(await sw.siteWorkerReady(1000), true);
    assert.ok(Date.now() - start < 100, "handled already: no wait");

    container.controller = null;
    start = Date.now();
    assert.equal(await sw.siteWorkerReady(150), false);
    const waited = Date.now() - start;
    assert.ok(waited >= 140 && waited < 400, `one deadline in all (${waited} ms)`);
  } finally {
    if (saved) Object.defineProperty(globalThis, "navigator", saved);
    else delete globalThis.navigator;
  }
});
