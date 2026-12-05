import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(path.join(tmpdir(), "view-position-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const result = await build({ entryPoints: ["src/utils/editor/view-position.ts"], bundle: true, format: "esm", write: false });
const file = path.join(dir, "view-position.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { isViewPosition, readViewPosition, restoreViewPosition } = await import(pathToFileURL(file).href);

const quiet = () => { const warn = console.warn; console.warn = () => {}; return () => { console.warn = warn; }; };

function bridge(answer) {
  const calls = [];
  return { calls, callCommand: async (code, options) => { calls.push({ code, options }); return answer(code); } };
}

test("text documents: the paragraph index is read and restored without recalculating", async () => {
  const b = bridge((code) => (code.includes("GetInternalId") ? 1557 : true));
  assert.deepEqual(await readViewPosition({}, b, "word"), { kind: "word", paragraph: 1557 });
  assert.equal(await restoreViewPosition({}, b, { kind: "word", paragraph: 1557 }), true);
  assert.deepEqual(b.calls[1].options.scope, { paragraph: 1557 });
  assert.ok(b.calls.every((c) => c.options?.recalculate === false));
  // A paragraph that no longer exists
  assert.equal(await restoreViewPosition({}, bridge(() => false), { kind: "word", paragraph: 99999 }), false);
});

test("text documents: no cursor (e.g. in a header) gives no position", async () => {
  assert.equal(await readViewPosition({}, bridge(() => null), "word"), null);
});

test("spreadsheets: the sheet is shown before the selection is found", async () => {
  const calls = [];
  const api = {
    asc_getActiveWorksheetIndex: () => 0,
    asc_getActiveRangeStr: () => "$H$60:$J$64",
    asc_getWorksheetsCount: () => 4,
    asc_showWorksheet: (i) => calls.push(["show", i]),
    asc_findCell: (r) => calls.push(["find", r]),
  };
  const win = { Asc: { editor: api } };
  assert.deepEqual(await readViewPosition(win, bridge(() => null), "cell"), { kind: "cell", sheet: 0, range: "$H$60:$J$64" });
  assert.equal(await restoreViewPosition(win, bridge(() => null), { kind: "cell", sheet: 3, range: "$H$60:$J$64" }), true);
  assert.deepEqual(calls, [["show", 3], ["find", "$H$60:$J$64"]]);
  // A sheet that no longer exists is not shown
  assert.equal(await restoreViewPosition(win, bridge(() => null), { kind: "cell", sheet: 9, range: "A1" }), false);
});

test("presentations and PDF: the page is restored only if it still exists", async () => {
  const went = [];
  const win = { Asc: { editor: { getCurrentPage: () => 2, getCountPages: () => 3, goToPage: (p) => went.push(p) } } };
  assert.deepEqual(await readViewPosition(win, bridge(() => null), "slide"), { kind: "page", page: 2 });
  assert.deepEqual(await readViewPosition(win, bridge(() => null), "pdf"), { kind: "page", page: 2 });
  assert.equal(await restoreViewPosition(win, bridge(() => null), { kind: "page", page: 2 }), true);
  assert.equal(await restoreViewPosition(win, bridge(() => null), { kind: "page", page: 5 }), false);
  assert.deepEqual(went, [2]);
});

test("stored positions are checked before use", () => {
  assert.equal(isViewPosition({ kind: "word", paragraph: 3 }), true);
  assert.equal(isViewPosition({ kind: "word", paragraph: -1 }), false);
  assert.equal(isViewPosition({ kind: "word", pos: 3 }), false);
  assert.equal(isViewPosition({ kind: "word", page: 0, text: "" }), false);
  assert.equal(isViewPosition({ kind: "cell", sheet: 0, range: "A1); alert(1" }), false);
  assert.equal(isViewPosition({ kind: "page", page: 1.5 }), false);
  assert.equal(isViewPosition(null), false);
});

test("an editor that throws gives no position instead of failing", async () => {
  const restore = quiet();
  try {
    const win = { Asc: { editor: { getCurrentPage: () => { throw new Error("not ready"); } } } };
    assert.equal(await readViewPosition(win, bridge(() => null), "slide"), null);
  } finally { restore(); }
});
