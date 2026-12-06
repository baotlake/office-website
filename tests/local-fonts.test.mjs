// Device fonts in the editor (src/utils/editor/local-fonts.ts).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-local-fonts-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

const result = await build({ entryPoints: ["src/utils/editor/local-fonts.ts"], bundle: true, format: "esm", write: false });
const file = path.join(temporaryDir, "local-fonts.mjs");
writeFileSync(file, result.outputFiles[0].text);
const lf = await import(pathToFileURL(file).href);

const fontFileBuild = await build({ entryPoints: ["src/utils/editor/font-file.ts"], bundle: true, format: "esm", write: false });
const fontFilePath = path.join(temporaryDir, "font-file.mjs");
writeFileSync(fontFilePath, fontFileBuild.outputFiles[0].text);
const fontFile = await import(pathToFileURL(fontFilePath).href);

const fontsBuild = await build({
  entryPoints: ["src/utils/editor/fonts.ts"], bundle: true, format: "esm", write: false,
  define: { "import.meta.env": "{}" },
});
const fontsPath = path.join(temporaryDir, "fonts.mjs");
writeFileSync(fontsPath, fontsBuild.outputFiles[0].text);
const exportFonts = await import(pathToFileURL(fontsPath).href);

// --- minimal sfnt builders --------------------------------------------------

function sfnt(tables) {
  const entries = Object.entries(tables);
  const header = 12 + entries.length * 16;
  const size = entries.reduce((n, [, b]) => n + ((b.length + 3) & ~3), header);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x00010000);
  v.setUint16(4, entries.length);
  let offset = header;
  entries.forEach(([tag, bytes], i) => {
    for (let j = 0; j < 4; j++) out[12 + i * 16 + j] = tag.charCodeAt(j);
    v.setUint32(12 + i * 16 + 8, offset);
    v.setUint32(12 + i * 16 + 12, bytes.length);
    out.set(bytes, offset);
    offset += (bytes.length + 3) & ~3;
  });
  return out;
}

function nameTable(postscriptName) {
  const str = new Uint8Array(postscriptName.length * 2);
  [...postscriptName].forEach((c, i) => { str[i * 2] = 0; str[i * 2 + 1] = c.charCodeAt(0); });
  const t = new Uint8Array(6 + 12 + str.length);
  const v = new DataView(t.buffer);
  v.setUint16(2, 1); v.setUint16(4, 18);
  v.setUint16(6, 3); v.setUint16(8, 1); v.setUint16(10, 0x409); v.setUint16(12, 6); v.setUint16(14, str.length); v.setUint16(16, 0);
  t.set(str, 18);
  return t;
}

/** name table with records { id, value, language? } (Windows, UTF-16BE). */
function nameTableOf(records) {
  const strings = records.map((r) => {
    const b = new Uint8Array(r.value.length * 2);
    [...r.value].forEach((c, i) => { b[i * 2] = c.charCodeAt(0) >> 8; b[i * 2 + 1] = c.charCodeAt(0) & 0xff; });
    return b;
  });
  const head = 6 + records.length * 12;
  const t = new Uint8Array(head + strings.reduce((n, b) => n + b.length, 0));
  const v = new DataView(t.buffer);
  v.setUint16(2, records.length); v.setUint16(4, head);
  let offset = 0;
  records.forEach((r, i) => {
    const rec = 6 + i * 12;
    v.setUint16(rec, 3); v.setUint16(rec + 2, 1); v.setUint16(rec + 4, r.language ?? 0x409); v.setUint16(rec + 6, r.id);
    v.setUint16(rec + 8, strings[i].length); v.setUint16(rec + 10, offset);
    t.set(strings[i], head + offset);
    offset += strings[i].length;
  });
  return t;
}

const fontTables = (names, extra = {}) => ({
  cmap: new Uint8Array(4), head: new Uint8Array(54), hhea: new Uint8Array(36), hmtx: new Uint8Array(4),
  maxp: new Uint8Array(6), glyf: new Uint8Array(4), name: nameTableOf(names), ...extra,
});

function os2(fsType) {
  const t = new Uint8Array(78);
  new DataView(t.buffer).setUint16(8, fsType);
  return t;
}

/** Collection whose faces are standalone sfnts placed one after another. */
function ttc(faces) {
  const head = 12 + faces.length * 4;
  const total = faces.reduce((n, f) => n + f.length, head);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  "ttcf".split("").forEach((c, i) => (out[i] = c.charCodeAt(0)));
  v.setUint32(4, 0x00010000);
  v.setUint32(8, faces.length);
  let offset = head;
  faces.forEach((face, i) => {
    v.setUint32(12 + i * 4, offset);
    // rebase table offsets to the collection
    const copy = face.slice();
    const fv = new DataView(copy.buffer);
    for (let t = 0; t < fv.getUint16(4); t++) fv.setUint32(12 + t * 16 + 8, fv.getUint32(12 + t * 16 + 8) + offset);
    out.set(copy, offset);
    offset += face.length;
  });
  return out;
}

const fontData = (family, style, bytes, postscriptName = `${family}-${style}`.replace(/\s/g, "")) => ({
  family, style, fullName: `${family} ${style}`, postscriptName,
  blob: async () => new Blob([bytes ?? sfnt({ name: nameTable(postscriptName) })]),
});

/** Reads CFontSelect records like sdkjs map.js fromStream (format version 2). */
function readSelection(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const L = () => { const x = v.getInt32(p, true); p += 4; return x; };
  const S = (n) => { const s = new TextDecoder().decode(bytes.subarray(p, p + n)); p += n; return s; };
  const count = L();
  const records = [];
  for (let r = 0; r < count; r++) {
    const start = p;
    const len = L();
    const name = S(L());
    const names = Array.from({ length: L() }, () => S(L()));
    const filePath = S(L());
    const index = L(), italic = L(), bold = L(), fixed = L();
    const panose = L(); // length, then the bytes
    p += panose;
    p += 6 * 4;
    const weight = v.getUint16(p, true);
    records.push({ name, names, path: filePath, index, italic, bold, fixed, weight });
    p = start + len;
  }
  return { count, records, end: p };
}

/** The local font ids an editor got, and the id of its face `i` (ids carry the font session). */
const localIds = (editor) => editor.__fonts_files.filter((f) => f.startsWith("local_font_"));
const sessionPrefix = (editor) => localIds(editor)[0].replace(/\d+$/, "");

/** Opens an "editor" with the current catalog; returns it after AllFonts.js. */
function openEditor(files = ["000"], infos = []) {
  const editor = {};
  lf.installFontHooks(editor);
  editor.__fonts_files = files;
  editor.__fonts_infos = infos;
  return editor;
}

// --- tests ------------------------------------------------------------------

test("classifyFace maps styles to slots and keeps other weights as families", () => {
  assert.deepEqual(lf.classifyFace("Arial", "Regular"), { name: "Arial", slot: 0 });
  assert.deepEqual(lf.classifyFace("Arial", "Italic"), { name: "Arial", slot: 1 });
  assert.deepEqual(lf.classifyFace("Arial", "Bold"), { name: "Arial", slot: 2 });
  assert.deepEqual(lf.classifyFace("Arial", "Bold Italic"), { name: "Arial", slot: 3 });
  assert.deepEqual(lf.classifyFace("Microsoft YaHei", "Light"), { name: "Microsoft YaHei Light", slot: 0 });
  assert.deepEqual(lf.classifyFace("Inter", "Semibold Italic"), { name: "Inter Semibold", slot: 1 });
});

test("buildCatalog groups faces, adds aliases and guarantees a regular face", () => {
  const { families } = lf.buildCatalog([
    fontData("Microsoft YaHei", "Regular"),
    fontData("Microsoft YaHei", "Bold"),
    fontData("Brush", "Bold"),
  ]);
  const yahei = families.find((f) => f.name === "Microsoft YaHei");
  assert.deepEqual(yahei.faces, [0, -1, 1, -1]);
  assert.ok(yahei.aliases.includes("微软雅黑"));
  assert.deepEqual(families.find((f) => f.name === "Brush").faces, [2, -1, 2, -1]);
});

test("added fonts are sorted in like the editor catalog (case-insensitive), keeping its order", () => {
  const existing = ["Abyssinica SIL", "Ani", "AR PL UKai CN", "Arial", "ASCW3", "Verdana"];
  const added = ["ani2", "Apple Color Emoji", "Avenir", "Zapfino"];
  assert.deepEqual([...added].sort(lf.compareFontNames), added);
  assert.deepEqual(lf.mergeFontOrder(existing, added), [0, 1, -1, -2, 2, 3, 4, -3, 5, -4]);
  assert.deepEqual(lf.mergeFontOrder([], ["A"]), [-1]);
  assert.deepEqual(lf.mergeFontOrder(["A"], []), [0]);
});

test("selection records decode like sdkjs reads them", () => {
  const record = lf.encodeSelectRecord({ name: "Microsoft YaHei", aliases: ["微软雅黑"], path: "local_font_3", bold: true, italic: false });
  const bytes = new Uint8Array(4 + record.length);
  new DataView(bytes.buffer).setInt32(0, 1, true);
  bytes.set(record, 4);
  const { records, end } = readSelection(bytes);
  assert.equal(end, bytes.length);
  assert.deepEqual(records[0], { name: "Microsoft YaHei", names: ["微软雅黑"], path: "local_font_3", index: 0, italic: 0, bold: 1, fixed: 0, weight: 700 });
});

test("the editor catalog is extended while AllFonts.js assigns it", async () => {
  globalThis.window = globalThis;
  globalThis.queryLocalFonts = async () => [
    fontData("Microsoft YaHei", "Regular"), fontData("Microsoft YaHei", "Bold"), fontData("Arial", "Regular"),
  ];
  assert.ok(await lf.loadLocalFonts({ prompt: true }));

  const editor = {};
  assert.equal(lf.installFontHooks(editor), true);
  editor.__fonts_files = ["000", "001"];
  editor.__fonts_infos = [["Arial", 0, 0, -1, 0, -1, 0, -1, 0], ["ASCW3", 1, 0, -1, 0, -1, 0, -1, 0]];
  const original = lf.encodeSelectRecord({ name: "Arial", aliases: [], path: "/x/arial.ttf", bold: false, italic: false });
  const bin = new Uint8Array(4 + original.length);
  new DataView(bin.buffer).setInt32(0, 1, true);
  bin.set(original, 4);
  editor.g_fonts_selection_bin = Buffer.from(bin).toString("base64");

  const p = sessionPrefix(editor);
  assert.match(p, /^local_font_\d+_$/);
  assert.deepEqual(editor.__fonts_files, ["000", "001", `${p}0`, `${p}1`, `${p}2`]);
  // Arial exists in the catalog: only Microsoft YaHei is added
  assert.deepEqual(editor.__fonts_infos.at(-1), ["Microsoft YaHei", 2, 0, -1, 0, 3, 0, -1, 0]);
  assert.equal(editor.__fonts_infos.length, 3);
  assert.deepEqual(lf.getMergedFonts().layout, [0, 1, -1]);
  const { count, records } = readSelection(new Uint8Array(Buffer.from(editor.g_fonts_selection_bin, "base64")));
  assert.equal(count, 3);
  assert.deepEqual(records.slice(1).map((r) => [r.name, r.path, r.bold]), [
    ["Microsoft YaHei", `${p}0`, 0],
    ["Microsoft YaHei", `${p}1`, 1],
  ]);
  delete editor.__fonts_files; // sdkjs deletes the globals after reading them
  assert.equal(editor.__fonts_files, undefined);
});

test("font files are served XOR-encoded; collections are reduced to the requested face", async () => {
  const a = sfnt({ name: nameTable("FaceA"), "OS/2": os2(0) });
  const b = sfnt({ name: nameTable("FaceB"), "OS/2": os2(2) });
  globalThis.queryLocalFonts = async () => [fontData("Coll", "Bold", ttc([a, b]), "FaceB")];
  await lf.loadLocalFonts({ prompt: true });
  const face = await lf.getFaceBytes(0);
  assert.notEqual(String.fromCharCode(...face.subarray(0, 4)), "ttcf");
  assert.equal(lf.isEmbeddable(face), false); // fsType 2: restricted
  assert.equal(lf.isEmbeddable(a), true);

  const editor = openEditor();
  const res = await lf.handleLocalFontRequest(new Request(`https://cdn.example/v1/fonts/${localIds(editor)[0]}`));
  const served = new Uint8Array(await res.arrayBuffer());
  const key = [0xa0, 0x66, 0xd6, 0x20, 0x14, 0x96, 0x47, 0xfa, 0x95, 0x69, 0xb8, 0x50, 0xb0, 0x41, 0x49, 0x48];
  for (let i = 0; i < 32; i++) served[i] ^= key[i % 16];
  // the face, named as the catalog lists it ("Coll": a bold-only family, also its regular)
  assert.deepEqual(served, lf.renameFace(face, "Coll", 0, "FaceB"));
  assert.equal(String.fromCharCode(...served.subarray(0, 4)), String.fromCharCode(...face.subarray(0, 4)));
  assert.equal(await lf.handleLocalFontRequest(new Request("https://cdn.example/v1/fonts/000")), null);
});

test("extractFace keeps every table of the chosen face", () => {
  const a = sfnt({ name: nameTable("FaceA"), cmap: new Uint8Array([1, 2, 3]) });
  const b = sfnt({ name: nameTable("FaceB"), cmap: new Uint8Array([4, 5, 6, 7, 8]) });
  const out = lf.extractFace(ttc([a, b]), "FaceB");
  const v = new DataView(out.buffer);
  const tables = {};
  for (let i = 0; i < v.getUint16(4); i++) {
    const tag = String.fromCharCode(...out.subarray(12 + i * 16, 16 + i * 16));
    tables[tag] = out.subarray(v.getUint32(12 + i * 16 + 8), v.getUint32(12 + i * 16 + 8) + v.getUint32(12 + i * 16 + 12));
  }
  assert.deepEqual([...tables.cmap], [4, 5, 6, 7, 8]);
  assert.equal(lf.extractFace(a, "x"), a); // not a collection: unchanged
});

test("a device font that can't be read is replaced by a catalog font, not a fatal 404", async () => {
  globalThis.queryLocalFonts = async () => [{ family: "Gone", style: "Regular", fullName: "Gone", postscriptName: "Gone", blob: async () => { throw new Error("uninstalled"); } }];
  await lf.loadLocalFonts({ prompt: true });
  const editor = openEditor();
  const fetched = [];
  globalThis.fetch = async (url) => { fetched.push(url); return new Response(new Uint8Array([1, 2, 3])); };
  const res = await lf.handleLocalFontRequest(new Request(`https://cdn.example/v1/fonts/${localIds(editor)[0]}`));
  assert.equal(res.status, 200);
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [1, 2, 3]);
  assert.deepEqual(fetched, ["https://cdn.example/v1/fonts/000"]);
});

test("font files: faces, names, localized aliases and rejected formats", () => {
  const ff = fontFile;
  const regular = sfnt(fontTables([
    { id: 1, value: "Source Han Sans SC" }, { id: 2, value: "Regular" },
    { id: 1, value: "思源黑体", language: 0x804 },
    { id: 4, value: "Source Han Sans SC Regular" }, { id: 6, value: "SourceHanSansSC-Regular" },
  ], { "OS/2": os2(8) }));
  const [face] = ff.parseFontFile(regular);
  assert.deepEqual(face, {
    family: "Source Han Sans SC", style: "Regular", fullName: "Source Han Sans SC Regular",
    postscriptName: "SourceHanSansSC-Regular", aliases: ["思源黑体"], fsType: 8,
  });
  // typographic family / subfamily win over the legacy names
  const medium = sfnt(fontTables([
    { id: 1, value: "Inter Medium" }, { id: 2, value: "Regular" }, { id: 16, value: "Inter" }, { id: 17, value: "Medium Italic" },
  ]));
  assert.deepEqual(ff.parseFontFile(medium)[0].family, "Inter");
  assert.deepEqual(ff.parseFontFile(medium)[0].style, "Medium Italic");
  assert.equal(ff.parseFontFile(ttc([regular, medium])).length, 2);

  const code = (bytes) => { try { ff.parseFontFile(bytes); return "ok"; } catch (e) { return e.code; } };
  assert.equal(code(Uint8Array.from([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0])), "woff");
  assert.equal(code(new TextEncoder().encode("hello, this is not a font")), "not-a-font");
  assert.equal(code(sfnt({ name: nameTableOf([{ id: 1, value: "X" }]) })), "damaged"); // no cmap/glyphs
  assert.equal(code(regular.subarray(0, 40)), "damaged");
});

test("added font files win over device fonts and replace editor fonts in place", async () => {
  const added = (family, style, file) => ({ ...fontData(family, style), addedFile: file, aliases: [] });
  const catalog = lf.buildCatalog([
    added("Arial", "Regular", "f1"),
    added("Pacifico", "Regular", "f2"),
    fontData("Arial", "Regular"), fontData("Arial", "Bold"), // device Arial: replaced by the added one
    fontData("Zapfino", "Regular"),
  ]);
  assert.deepEqual(catalog.families.map((f) => [f.name, f.added, f.faces]), [
    ["Arial", true, [0, -1, -1, -1]],
    ["Pacifico", true, [1, -1, -1, -1]],
    ["Zapfino", false, [4, -1, -1, -1]],
  ]);

  globalThis.__officeLocalFonts.catalog = catalog;
  const editor = {};
  lf.installFontHooks(editor);
  editor.__fonts_files = ["000", "001", "002"];
  editor.__fonts_infos = [
    ["Arial", 0, 0, -1, 0, -1, 0, -1, 0], ["ASCW3", 1, 0, -1, 0, -1, 0, -1, 0], ["Times New Roman", 2, 0, -1, 0, -1, 0, -1, 0],
  ];
  const records = [
    lf.encodeSelectRecord({ name: "Arial", aliases: [], path: "/f/arial.ttf", bold: false, italic: false }),
    lf.encodeSelectRecord({ name: "Times New Roman", aliases: [], path: "/f/times.ttf", bold: false, italic: false }),
  ];
  const bin = new Uint8Array(4 + records.reduce((n, r) => n + r.length, 0));
  new DataView(bin.buffer).setInt32(0, 2, true);
  bin.set(records[0], 4); bin.set(records[1], 4 + records[0].length);
  editor.g_fonts_selection_bin = Buffer.from(bin).toString("base64");

  // Arial keeps its place but uses the added file; Pacifico and Zapfino are sorted in
  assert.deepEqual(editor.__fonts_infos.map((r) => [r[0], r[1]]), [
    ["Arial", 3], ["ASCW3", 1], ["Pacifico", 4], ["Times New Roman", 2], ["Zapfino", 7],
  ]);
  assert.deepEqual(lf.getMergedFonts().layout, [-1, 1, -2, 2, -3]);
  // per-script fallback fonts follow their rows (Times New Roman moved from 2 to 3)
  editor.__fonts_ranges = [0, 31, 0, 32, 126, 2, 127, 127, 1];
  assert.deepEqual(editor.__fonts_ranges, [0, 31, 0, 32, 126, 3, 127, 127, 1]);
  const sel = readSelection(new Uint8Array(Buffer.from(editor.g_fonts_selection_bin, "base64")));
  assert.deepEqual(sel.records.map((r) => [r.name, r.path]), [
    ["Times New Roman", "/f/times.ttf"], ["Arial", `${sessionPrefix(editor)}0`], ["Pacifico", `${sessionPrefix(editor)}1`],
    ["Zapfino", `${sessionPrefix(editor)}4`],
  ]);
});

test("removeSelectRecords leaves unexpected data untouched", () => {
  const junk = Uint8Array.from([1, 0, 0, 0, 3, 0, 0, 0]);
  assert.equal(lf.removeSelectRecords(junk, new Set(["arial"])), junk);
});

test("served faces carry the catalog's family name, so the editor shapes with the right face", () => {
  const light = sfnt(fontTables([
    { id: 1, value: "Songti TC" }, { id: 2, value: "Light" }, { id: 6, value: "STSongti-TC-Light" },
  ], { "OS/2": os2(0) }));
  const renamed = lf.renameFace(light, "Songti TC Light", 0, "STSongti-TC-Light");
  const [face] = fontFile.parseFontFile(renamed);
  assert.equal(face.family, "Songti TC Light");
  assert.equal(face.style, "Regular");
  assert.equal(face.postscriptName, "STSongti-TC-Light");
  assert.equal(lf.isEmbeddable(renamed), true); // other tables kept
  const bold = fontFile.parseFontFile(lf.renameFace(light, "Songti TC", 2, "X"))[0];
  assert.deepEqual([bold.family, bold.style, bold.fullName], ["Songti TC", "Bold", "Songti TC Bold"]);
});

test("localized names: device families from the table (with weight suffix), added files CJK first", () => {
  assert.deepEqual(lf.familyAliases("Songti TC"), ["宋體-繁"]);
  assert.deepEqual(lf.familyAliases("Songti TC Light"), ["宋體-繁 Light"]);
  assert.deepEqual(lf.familyAliases("Arial"), []);
  const font = sfnt(fontTables([
    { id: 1, value: "Some Gothic" }, { id: 2, value: "Regular" },
    { id: 1, value: "Quelque Gothique", language: 0x40c },
    { id: 1, value: "某ゴシック", language: 0x411 },
    { id: 1, value: "某黑体", language: 0x804 },
  ]));
  assert.deepEqual(fontFile.parseFontFile(font)[0].aliases, ["某黑体", "某ゴシック", "Quelque Gothique"]);
  assert.equal(fontFile.isEastAsian("宋體-繁"), true);
  assert.equal(fontFile.isEastAsian("Songti TC"), false);
});

test("an open editor keeps its fonts when the catalog is refreshed later", async () => {
  const serve = async (id) => {
    const res = await lf.handleLocalFontRequest(new Request(`https://cdn.example/v1/fonts/${id}`));
    const bytes = new Uint8Array(await res.arrayBuffer());
    for (let i = 0; i < 32; i++) bytes[i] ^= [0xa0, 0x66, 0xd6, 0x20, 0x14, 0x96, 0x47, 0xfa, 0x95, 0x69, 0xb8, 0x50, 0xb0, 0x41, 0x49, 0x48][i % 16];
    return fontFile.parseFontFile(bytes)[0].postscriptName;
  };
  const face = (ps) => fontData(ps, "Regular", sfnt(fontTables([{ id: 1, value: ps }, { id: 6, value: ps }])), ps);
  globalThis.queryLocalFonts = async () => [face("Alpha")];
  await lf.loadLocalFonts({ prompt: true });
  const first = openEditor();
  const id = localIds(first)[0];
  assert.equal(await serve(id), "Alpha");

  // device fonts read again (e.g. after the editor's 3 s limit): face 0 is now another font
  globalThis.queryLocalFonts = async () => [face("Beta"), face("Alpha")];
  await lf.loadLocalFonts({ prompt: true });
  assert.equal(await serve(id), "Alpha"); // same id, same font for the editor that got it
  const second = openEditor();
  assert.notEqual(localIds(second)[0], id);
  assert.equal(await serve(localIds(second)[0]), "Beta");
  assert.equal(await serve(id), "Alpha");
});

test("PDF export lists its fonts for x2t (font_selection.bin), CFF fonts included", () => {
  const os2Full = (weight, fsType, unicode1) => {
    const t = new Uint8Array(96);
    const v = new DataView(t.buffer);
    v.setUint16(0, 4); v.setUint16(4, weight); v.setUint16(6, 5); v.setUint16(8, fsType);
    t[32] = 2; t[33] = 11; // panose: Latin text, sans
    v.setUint32(42, unicode1); v.setUint32(78, 1);
    v.setInt16(68, 880); v.setInt16(70, -120); v.setInt16(86, 500); v.setInt16(88, 700);
    return t;
  };
  const cff = sfnt(fontTables([{ id: 1, value: "PingFang SC" }], { "OS/2": os2Full(400, 4, 0x287), "CFF ": new Uint8Array(8) }));
  cff.set([0x4f, 0x54, 0x54, 0x4f], 0); // "OTTO": CFF outlines
  const info = fontFile.readFontInfo(cff);
  assert.equal(info.format, 2);
  assert.deepEqual([info.weight, info.fsType, info.ranges[0], info.ranges[4], info.ascent, info.capHeight], [400, 4, 0x287, 1, 880, 700]);

  const ttf = sfnt(fontTables([{ id: 1, value: "Some Font" }], { "OS/2": os2Full(700, 8, 1) }));
  const bin = exportFonts.fontSelection({ "PingFang SC.ttf": cff, "Some Font_Bold_Italic.ttf": ttf, "font_selection.bin": new Uint8Array(4) });
  const { count, records, end } = readSelection(bin);
  assert.equal(count, 2);
  assert.equal(end, bin.length);
  assert.deepEqual(records.map((r) => [r.name, r.path, r.bold, r.italic, r.weight]), [
    ["PingFang SC", "PingFang SC.ttf", 0, 0, 400],
    ["Some Font", "Some Font_Bold_Italic.ttf", 1, 1, 700],
  ]);
});
