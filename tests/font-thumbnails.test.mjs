// Font list sprite rows and their cache record (src/utils/editor/font-thumbnails.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-font-thumbnails-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({ entryPoints: ["src/utils/editor/font-thumbnails.ts"], bundle: true, format: "esm", write: false });
const file = path.join(temporaryDir, "font-thumbnails.mjs");
writeFileSync(file, result.outputFiles[0].text);
const ft = await import(pathToFileURL(file).href);

/** RGBA pixels with the given alpha values. */
const rgba = (alphas) => {
  const pixels = new Uint8Array(alphas.length * 4);
  alphas.forEach((a, i) => (pixels[i * 4 + 3] = a));
  return pixels;
};

/** Decodes a sprite like web-apps CThumbnailLoader.openBinary (alpha only). */
function decodeSprite(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = v.getInt32(0), height = v.getInt32(4), count = v.getInt32(8);
  const alpha = [];
  for (let i = 12; i < bytes.length; i++) {
    if (bytes[i] === 0) for (let n = bytes[++i]; n > 0; n--) alpha.push(0);
    else alpha.push(bytes[i]);
  }
  return { width, height, count, alpha };
}

function sprite(width, height, rowAlphas) {
  const rows = rowAlphas.map((a) => ft.encodeRow(rgba(a)));
  const out = new Uint8Array(12 + rows.reduce((n, r) => n + r.length, 0));
  const v = new DataView(out.buffer);
  v.setInt32(0, width); v.setInt32(4, height); v.setInt32(8, rowAlphas.length);
  let p = 12;
  for (const r of rows) { out.set(r, p); p += r.length; }
  return out;
}

test("rows are RLE-encoded alpha with runs split at 255", () => {
  assert.deepEqual([...ft.encodeRow(rgba([0, 0, 7, 0]))], [0, 2, 7, 0, 1]);
  const long = ft.encodeRow(rgba(new Array(300).fill(0)));
  assert.deepEqual([...long], [0, 255, 0, 45]);
  assert.equal(ft.countRowPixels(long), 300);
  assert.equal(ft.countRowPixels(Uint8Array.from([5, 0])), -1); // dangling run
  assert.equal(ft.countRowPixels(Uint8Array.from([0, 0])), -1); // empty run
});

test("row size follows the sprite variant web-apps picks", () => {
  assert.deepEqual(ft.rowSizeForRatio(1), { width: 300, height: 28 });
  assert.deepEqual(ft.rowSizeForRatio(1.3), { width: 375, height: 35 });
  assert.deepEqual(ft.rowSizeForRatio(2), { width: 600, height: 56 });
  assert.deepEqual(ft.rowSizeForRatio(3), { width: 600, height: 56 });
});

test("cached rows that don't decode to a full row are rejected", () => {
  const rows = new Map([
    ["local:A", ft.encodeRow(rgba([0, 9, 0, 0]))],
    ["local:B", ft.encodeRow(rgba([1, 2, 3, 4]))],
    ["local:C", ft.encodeRow(rgba([0, 0]))], // 2 pixels: wrong size
    ["local:D", Uint8Array.from([7, 0])], // truncated
  ]);
  const valid = [...rows].filter(([, row]) => ft.countRowPixels(row) === 4).map(([key]) => key);
  assert.deepEqual(valid, ["local:A", "local:B"]);
  // rows are identified by font and drawn name: the same name shares a row
  assert.equal(ft.rowId("local:A", "Arial"), ft.rowId("local:A", "Arial"));
  assert.notEqual(ft.rowId("local:A", "Songti TC"), ft.rowId("local:A", "宋體-繁"));
});

test("sprite rows are split even when a transparent run continues into the next row", () => {
  // 2 rows of 3 pixels: [4, 0, 0] [0, 0, 6] — the generator writes "4, 0 4, 6"
  const original = Uint8Array.from([0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0, 2, 4, 0, 4, 6]);
  const rows = ft.splitRows(original);
  assert.deepEqual(rows.map((r) => [...r]), [[4, 0, 2], [0, 2, 6]]);
  assert.throws(() => ft.splitRows(original.subarray(0, 15)), /1 of 2 rows/); // ends inside row 2
});

test("rows are arranged by layout: original rows, added rows, blanks for missing rows", () => {
  const original = sprite(2, 1, [[5, 0], [0, 7]]);
  const added = [ft.encodeRow(rgba([0, 8])), ft.encodeRow(rgba([9, 9]))];
  const out = decodeSprite(ft.arrangeRows(original, [-1, 0, -2, 1, 2], added));
  assert.equal(out.count, 5);
  assert.equal(out.width, 2);
  assert.deepEqual(out.alpha, [0, 8, 5, 0, 9, 9, 0, 7, 0, 0]);
});

test("rows of added fonts without a preview stay blank, in merged order", () => {
  const original = sprite(2, 1, [[5, 0], [0, 7]]);
  // added row 0 missing (e.g. drawing failed): blank, the rest stays aligned
  const out = decodeSprite(ft.arrangeRows(original, [-1, 0, -2, 1], [undefined, ft.encodeRow(rgba([9, 9]))]));
  assert.deepEqual(out.alpha, [0, 0, 5, 0, 9, 9, 0, 7]);
  // no previews at all: original rows in merged order
  assert.deepEqual(decodeSprite(ft.arrangeRows(original, [-1, 0, -2, 1], [])).alpha, [0, 0, 5, 0, 0, 0, 0, 7]);
  // an empty sprite (header only) gives one blank row per font
  const empty = decodeSprite(ft.arrangeRows(original.slice(0, 12).fill(0, 8), [-1, -1, -1], []));
  assert.deepEqual([empty.count, empty.alpha.length], [3, 6]);
});
