// "Download as JPG/PNG" goes through PDF (src/utils/editor/image-export.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-image-export-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({
  entryPoints: ["src/utils/editor/image-export.ts"], bundle: true, format: "esm", write: false,
});
const file = path.join(temporaryDir, "image-export.mjs");
writeFileSync(file, result.outputFiles[0].text);
const { patchImageExport, countZipEntries } = await import(pathToFileURL(file).href);

const FileType = { PDF: 513, JPG: 1025, PNG: 1029, BMP: 1032, GIF: 1028, DOCX: 65 };

function fakeEditorWindow() {
  const calls = [];
  // Mimics sdkjs: the type lives in a (minified) property only sdkjs reads.
  function asc_CDownloadOptions(fileType) { this.x = fileType; }
  asc_CDownloadOptions.prototype.asc_setFileType = function (t) { this.x = t; };
  const editor = { asc_DownloadAs(options) { calls.push(options.x); } };
  return { calls, win: { Asc: { editor, asc_CDownloadOptions, c_oAscFileType: FileType } } };
}

test("image downloads are sent as PDF and the server is told the image format", () => {
  const { win, calls } = fakeEditorWindow();
  const seen = [];
  assert.equal(patchImageExport(win, (f) => seen.push(f)), true);
  const { Asc } = win;
  Asc.editor.asc_DownloadAs(new Asc.asc_CDownloadOptions(FileType.PNG));
  Asc.editor.asc_DownloadAs(new Asc.asc_CDownloadOptions(FileType.JPG));
  Asc.editor.asc_DownloadAs(new Asc.asc_CDownloadOptions(FileType.DOCX));
  const later = new Asc.asc_CDownloadOptions(FileType.DOCX);
  later.asc_setFileType(FileType.GIF);
  Asc.editor.asc_DownloadAs(later);
  assert.deepEqual(calls, [FileType.PDF, FileType.PDF, FileType.DOCX, FileType.PDF]);
  assert.deepEqual(seen, [{ format: 4, ext: "png" }, { format: 3, ext: "jpg" }, { format: 2, ext: "gif" }]);
  assert.ok(new Asc.asc_CDownloadOptions(FileType.PNG) instanceof Asc.asc_CDownloadOptions);
});

test("patching is idempotent and skipped when the editor API is missing", () => {
  const { win, calls } = fakeEditorWindow();
  const seen = [];
  patchImageExport(win, (f) => seen.push(f));
  patchImageExport(win, (f) => seen.push(f));
  win.Asc.editor.asc_DownloadAs(new win.Asc.asc_CDownloadOptions(FileType.PNG));
  assert.equal(seen.length, 1);
  assert.deepEqual(calls, [FileType.PDF]);
  assert.equal(patchImageExport({}, () => {}), false);
});

test("countZipEntries reads the central directory", () => {
  const eocd = new Uint8Array(22);
  const view = new DataView(eocd.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(10, 3, true);
  const zip = new Uint8Array(100 + 22);
  zip.set(eocd, 100);
  assert.equal(countZipEntries(zip), 3);
  assert.equal(countZipEntries(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 0);
});
