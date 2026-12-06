// Printing tells the server that the next PDF export is for printing
// (src/utils/editor/print.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-print-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({
  entryPoints: ["src/utils/editor/print.ts"], bundle: true, format: "esm", write: false,
});
const file = path.join(temporaryDir, "print.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { patchPrint } = await import(pathToFileURL(file).href);

function fakeEditorWindow() {
  const calls = [];
  const editor = {
    name: "api",
    asc_Print(...args) { calls.push({ self: this.name, args }); return "started"; },
  };
  return { calls, win: { Asc: { editor } } };
}

test("print tells the server before the editor exports the PDF", () => {
  const { win, calls } = fakeEditorWindow();
  const order = [];
  assert.equal(patchPrint(win, () => order.push("server told")), true);
  const options = { quickPrint: true };
  // web-apps calls it as a method of the API, with print options
  const returned = win.Asc.editor.asc_Print(options);
  order.push("printed");
  assert.equal(returned, "started");
  assert.deepEqual(calls, [{ self: "api", args: [options] }]);
  assert.deepEqual(order, ["server told", "printed"]);
});

test("patching is idempotent and skipped when the editor API is missing", () => {
  const { win, calls } = fakeEditorWindow();
  let told = 0;
  patchPrint(win, () => told++);
  patchPrint(win, () => told++);
  win.Asc.editor.asc_Print();
  assert.equal(told, 1);
  assert.equal(calls.length, 1);
  assert.equal(patchPrint({}, () => {}), false);
  assert.equal(patchPrint({ Asc: { editor: {} } }, () => {}), false);
});
