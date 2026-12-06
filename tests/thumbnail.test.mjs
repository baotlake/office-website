// When draft thumbnails are taken (src/utils/editor/thumbnail.ts): never
// while the user is working in the editor.
import assert from "node:assert/strict";
import { after, beforeEach, afterEach, mock, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-thumbnail-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({
  entryPoints: ["src/utils/editor/thumbnail.ts"], bundle: true, format: "esm", write: false,
});
const file = path.join(temporaryDir, "thumbnail.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { trackThumbnail } = await import(pathToFileURL(file).href);

// Node's mock clock skips timers set during a tick: advance in small steps
function advance(ms) {
  for (let left = ms; left > 0; left -= 10) mock.timers.tick(Math.min(10, left));
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

let page;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  page = new EventTarget();
  page.visibilityState = "visible";
  globalThis.document = page;
  globalThis.window = globalThis;
  globalThis.requestIdleCallback = (callback) => setTimeout(callback, 50);
  globalThis.cancelIdleCallback = (handle) => clearTimeout(handle);
});
afterEach(() => {
  mock.timers.reset();
  delete globalThis.document;
  delete globalThis.window;
  delete globalThis.requestIdleCallback;
  delete globalThis.cancelIdleCallback;
});

function setup({ draftId = "d1", hasThumbnail = true, documentType = "word" } = {}) {
  const editorDocument = new EventTarget();
  editorDocument.getElementById = () => null;
  const win = { document: editorDocument, devicePixelRatio: 2 };
  const controller = new AbortController();
  const draws = [];
  const saved = [];
  const tracker = trackThumbnail({
    win,
    documentType,
    signal: controller.signal,
    getDraftId: () => draftId,
    hasThumbnail: async () => hasThumbnail,
    save: async (id, blob) => saved.push([id, blob]),
    draw: () => { draws.push(Date.now()); return { canvas: true }; },
    encode: async () => "blob",
  });
  const type = (key = "a") => editorDocument.dispatchEvent(Object.assign(new Event("keydown"), { key }));
  return { tracker, controller, draws, saved, type, win };
}

test("waits until the user has stopped typing, then for idle time", async () => {
  const { tracker, draws, saved, type } = setup();
  // Typing for 10 s, an edit sent every second
  for (let i = 0; i < 10; i++) {
    type();
    tracker.markEdited();
    advance(1000);
  }
  assert.equal(draws.length, 0, "nothing while typing");
  advance(2900);
  assert.equal(draws.length, 0, "not before 4 s of quiet");
  advance(200);
  assert.equal(draws.length, 1, "once quiet and idle");
  await flush();
  assert.deepEqual(saved, [["d1", "blob"]]);
});

test("input during the wait for idle time postpones it", () => {
  const { tracker, draws, type } = setup();
  tracker.markEdited();
  advance(4000); // quiet: now waiting for idle (50 ms)
  type();
  advance(100);
  assert.equal(draws.length, 0);
  advance(4100);
  assert.equal(draws.length, 1);
});

test("no edit, no picture; at most one every 30 s while visible", () => {
  const { tracker, draws } = setup();
  advance(60_000);
  assert.equal(draws.length, 0);
  tracker.markEdited();
  advance(5000);
  assert.equal(draws.length, 1);
  tracker.markEdited();
  advance(10_000);
  assert.equal(draws.length, 1, "too soon after the last one");
  advance(25_000);
  assert.equal(draws.length, 2);
});

test("taken right away when the page is hidden or the editor left, if edited", () => {
  const { tracker, controller, draws } = setup();
  page.visibilityState = "hidden";
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(draws.length, 0, "unchanged: nothing to take");
  tracker.markEdited();
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(draws.length, 1);

  page.visibilityState = "visible";
  tracker.markEdited();
  controller.abort();
  assert.equal(draws.length, 2, "leaving the editor");
  advance(60_000);
  assert.equal(draws.length, 2, "nothing after the editor is gone");
});

test("an open File menu (its Print panel shares the preview) defers it", () => {
  const { tracker, draws, win } = setup();
  let menuOpen = true;
  win.document.getElementById = (id) => (id === "file-menu-panel" && menuOpen ? { offsetParent: {} } : null);
  tracker.markEdited();
  advance(5000);
  assert.equal(draws.length, 0);
  menuOpen = false;
  advance(5000);
  assert.equal(draws.length, 1);
});

test("a stored draft without a picture gets one; unstored or unsupported ones don't", async () => {
  const missing = setup({ hasThumbnail: false });
  await flush();
  advance(4100);
  assert.equal(missing.draws.length, 1);

  const unstored = setup({ draftId: null });
  unstored.tracker.markEdited();
  advance(10_000);
  assert.equal(unstored.draws.length, 0);

  const pdf = setup({ documentType: "pdf" });
  pdf.tracker.markEdited();
  advance(10_000);
  assert.equal(pdf.draws.length, 0);
});
