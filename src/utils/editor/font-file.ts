/**
 * Reads font files the user adds (TrueType / OpenType, single fonts or .ttc
 * collections): checks that the editor can use them and lists their faces
 * with the names and style the catalog needs.
 */

export const MAX_FONT_FILE_SIZE = 50 * 1024 * 1024;

export type ParsedFace = {
  /** Family the face belongs to (typographic family, name ID 16, else 1). */
  family: string;
  /** Style within the family (name ID 17, else 2), e.g. "Bold Italic". */
  style: string;
  fullName: string;
  postscriptName: string;
  /**
   * Family names in other languages, as documents may use them; Chinese,
   * Japanese and Korean ones first (the editor shows the first one to CJK users).
   */
  aliases: string[];
  /** OS/2 fsType (embedding permissions), 0 when absent. */
  fsType: number;
};

export class FontFileError extends Error {
  constructor(
    readonly code: "too-large" | "woff" | "not-a-font" | "damaged",
    message: string,
  ) {
    super(message);
    this.name = "FontFileError";
  }
}

const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

const ENGLISH = new Set([0x409, 0x809, 0xc09, 0x1009, 0x1409, 0x1809, 0x1c09, 0x2009, 0x2409, 0x2809, 0x2c09, 0x3009, 0x3409]);

type NameRecord = { platform: number; language: number; id: number; value: string };

/** Windows language IDs of Chinese (simplified, traditional), Japanese, Korean. */
const CJK_LANGUAGES = [0x804, 0x1004, 0x404, 0xc04, 0x1404, 0x411, 0x412];

/** Sort key of a localized name: CJK languages first, in the order above. */
function languageRank(record: NameRecord) {
  const i = record.platform === 3 ? CJK_LANGUAGES.indexOf(record.language) : -1;
  return i >= 0 ? i : CJK_LANGUAGES.length + (isEastAsian(record.value) ? 0 : 1);
}

const EAST_ASIAN = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

/** Whether a name is written in Chinese, Japanese or Korean script. */
export function isEastAsian(name: string) {
  return EAST_ASIAN.test(name);
}

function readNames(b: Uint8Array, view: DataView, start: number, end: number): NameRecord[] {
  const count = view.getUint16(start + 2);
  const strings = start + view.getUint16(start + 4);
  if (start + 6 + count * 12 > end) throw new FontFileError("damaged", "name table is truncated");
  const records: NameRecord[] = [];
  for (let i = 0; i < count; i++) {
    const rec = start + 6 + i * 12;
    const platform = view.getUint16(rec);
    const encoding = view.getUint16(rec + 2);
    const language = view.getUint16(rec + 4);
    const id = view.getUint16(rec + 6);
    const length = view.getUint16(rec + 8);
    const offset = strings + view.getUint16(rec + 10);
    if (![1, 2, 4, 6, 16, 17].includes(id) || offset + length > end) continue;
    let value = "";
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0))) {
      for (let j = 0; j + 1 < length; j += 2) value += String.fromCharCode(view.getUint16(offset + j));
    } else if (platform === 1 && encoding === 0) {
      value = String.fromCharCode(...b.subarray(offset, offset + length));
    } else {
      continue;
    }
    value = value.replace(/\0/g, "").trim();
    if (value) records.push({ platform, language, id, value });
  }
  return records;
}

/** English (or default) value of a name ID, preferring Windows records. */
function pick(records: NameRecord[], id: number) {
  const ofId = records.filter((r) => r.id === id);
  return (
    ofId.find((r) => r.platform === 3 && ENGLISH.has(r.language)) ??
    ofId.find((r) => r.platform === 1 && r.language === 0) ??
    ofId.find((r) => r.platform === 0) ??
    ofId[0]
  )?.value;
}

function readFace(b: Uint8Array, view: DataView, offset: number): ParsedFace {
  if (offset + 12 > b.length) throw new FontFileError("damaged", "font header is truncated");
  const version = view.getUint32(offset);
  if (version !== 0x00010000 && tag(b, offset) !== "OTTO" && tag(b, offset) !== "true") {
    throw new FontFileError("not-a-font", "not a TrueType/OpenType font");
  }
  const count = view.getUint16(offset + 4);
  if (offset + 12 + count * 16 > b.length) throw new FontFileError("damaged", "table directory is truncated");
  const tables = new Map<string, [number, number]>();
  for (let i = 0; i < count; i++) {
    const rec = offset + 12 + i * 16;
    const start = view.getUint32(rec + 8);
    const length = view.getUint32(rec + 12);
    if (start + length > b.length) throw new FontFileError("damaged", `table ${tag(b, rec)} is out of bounds`);
    tables.set(tag(b, rec), [start, length]);
  }
  for (const required of ["cmap", "head", "name", "hhea", "hmtx", "maxp"]) {
    if (!tables.has(required)) throw new FontFileError("damaged", `missing table ${required}`);
  }
  if (!tables.has("glyf") && !tables.has("CFF ") && !tables.has("CFF2")) {
    throw new FontFileError("damaged", "no glyph outlines");
  }
  const [nameStart, nameLength] = tables.get("name")!;
  const names = readNames(b, view, nameStart, nameStart + nameLength);
  const family = pick(names, 16) ?? pick(names, 1);
  if (!family) throw new FontFileError("damaged", "the font has no family name");
  const style = pick(names, 17) ?? pick(names, 2) ?? "Regular";
  const familyIds = names.some((r) => r.id === 16) ? 16 : 1;
  const aliases = [
    ...new Set(
      names
        .filter((r) => r.id === familyIds && r.value !== family)
        .sort((a, b) => languageRank(a) - languageRank(b))
        .map((r) => r.value),
    ),
  ];
  const os2 = tables.get("OS/2");
  const fsType = os2 && os2[1] >= 10 ? view.getUint16(os2[0] + 8) : 0;
  return {
    family,
    style,
    fullName: pick(names, 4) ?? `${family} ${style}`,
    postscriptName: pick(names, 6) ?? `${family}-${style}`.replace(/\s+/g, ""),
    aliases,
    fsType,
  };
}

/** The faces of a font file; throws FontFileError when it can't be used. */
export function parseFontFile(bytes: Uint8Array): ParsedFace[] {
  if (bytes.length > MAX_FONT_FILE_SIZE) throw new FontFileError("too-large", "the file is larger than 50 MB");
  if (bytes.length < 12) throw new FontFileError("not-a-font", "not a TrueType/OpenType font");
  const magic = tag(bytes, 0);
  if (magic === "wOFF" || magic === "wOF2") {
    throw new FontFileError("woff", "web fonts (WOFF/WOFF2) are not supported");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (magic !== "ttcf") return [readFace(bytes, view, 0)];
    const count = view.getUint32(8);
    if (count === 0 || 12 + count * 4 > bytes.length) throw new FontFileError("damaged", "collection header is truncated");
    return Array.from({ length: count }, (_, i) => readFace(bytes, view, view.getUint32(12 + i * 4)));
  } catch (error) {
    if (error instanceof FontFileError) throw error;
    throw new FontFileError("damaged", (error as Error).message);
  }
}

/** What a font selection record (CFontSelect / x2t CFontInfo) says about a font. */
export type FontSelectInfo = {
  /** 1 TrueType outlines, 2 CFF outlines (NSFonts::EFontFormat). */
  format: 1 | 2;
  fixed: boolean;
  panose: number[];
  /** ulUnicodeRange1–4, ulCodePageRange1–2. */
  ranges: number[];
  weight: number;
  width: number;
  familyClass: number;
  avgCharWidth: number;
  ascent: number;
  descent: number;
  lineGap: number;
  xHeight: number;
  capHeight: number;
  fsType: number;
};

/** Selection data of a single font (sfnt), read from its OS/2 and post tables. */
export function readFontInfo(bytes: Uint8Array): FontSelectInfo {
  const info: FontSelectInfo = {
    format: 1, fixed: false, panose: new Array(10).fill(0), ranges: [0, 0, 0, 0, 0, 0],
    weight: 400, width: 5, familyClass: 0, avgCharWidth: 0, ascent: 0, descent: 0, lineGap: 0,
    xHeight: 0, capHeight: 0, fsType: 0,
  };
  if (bytes.length < 12) return info;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(bytes, 0) === "OTTO") info.format = 2;
  const tables = new Map<string, [number, number]>();
  for (let i = 0, n = view.getUint16(4); i < n && 12 + i * 16 + 16 <= bytes.length; i++) {
    const rec = 12 + i * 16;
    tables.set(tag(bytes, rec), [view.getUint32(rec + 8), view.getUint32(rec + 12)]);
  }
  const os2 = tables.get("OS/2");
  if (os2 && os2[0] + 78 <= bytes.length && os2[1] >= 78) {
    const o = os2[0];
    const version = view.getUint16(o);
    info.avgCharWidth = view.getInt16(o + 2);
    info.weight = view.getUint16(o + 4);
    info.width = view.getUint16(o + 6);
    info.fsType = view.getUint16(o + 8);
    info.familyClass = view.getInt16(o + 30);
    info.panose = Array.from(bytes.subarray(o + 32, o + 42));
    info.ranges = [view.getUint32(o + 42), view.getUint32(o + 46), view.getUint32(o + 50), view.getUint32(o + 54), 0, 0];
    info.ascent = view.getInt16(o + 68);
    info.descent = view.getInt16(o + 70);
    info.lineGap = view.getInt16(o + 72);
    if (version >= 1 && os2[1] >= 86) {
      info.ranges[4] = view.getUint32(o + 78);
      info.ranges[5] = view.getUint32(o + 82);
    }
    if (version >= 2 && os2[1] >= 90) {
      info.xHeight = view.getInt16(o + 86);
      info.capHeight = view.getInt16(o + 88);
    }
  }
  const post = tables.get("post");
  if (post && post[0] + 16 <= bytes.length) info.fixed = view.getUint32(post[0] + 12) !== 0;
  return info;
}
