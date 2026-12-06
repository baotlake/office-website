/**
 * Fonts for PDF export.
 *
 * x2t renders text with the font files found in /working/fonts/, which is
 * empty unless we fill it. The editor assets already ship a font catalog
 * (sdkjs/common/AllFonts.js + fonts/<id>), so we reuse those files instead of
 * hosting a second copy.
 *
 * The editor pages may load sdkjs and fonts from another host than their
 * own folder, so the location is taken from where the editor actually got
 * AllFonts.js.
 */
import { getActiveEditorVersion } from "./versions";
import { encodeSelectRecord, getFaceBytes, getMergedFonts, isEmbeddable, renameFace } from "./local-fonts";
import { readFontInfo } from "./font-file";

// Catalog files have their first 32 bytes XORed with this key
const XOR_KEY = [
  160, 102, 214, 32, 20, 150, 71, 250, 149, 105, 184, 80, 176, 65, 73, 72,
];

// Order of the style slots in an AllFonts.js row:
// [name, regular, face, italic, face, bold, face, boldItalic, face]
const STYLE_SUFFIXES = ["", "_Italic", "_Bold", "_Bold_Italic"];

// Names documents often use, mapped to a catalog font with similar metrics
// or script coverage
const FONT_SUBSTITUTES: Record<string, string> = {
  Calibri: "Carlito",
  Cambria: "Caladea",
  "Segoe UI": "Open Sans",
  Tahoma: "DejaVu Sans",
  SimSun: "Droid Sans Fallback",
  NSimSun: "Droid Sans Fallback",
  "宋体": "Droid Sans Fallback",
  "新宋体": "Droid Sans Fallback",
  SimHei: "Droid Sans Fallback",
  "黑体": "Droid Sans Fallback",
  "Microsoft YaHei": "Droid Sans Fallback",
  "微软雅黑": "Droid Sans Fallback",
  DengXian: "Droid Sans Fallback",
  "等线": "Droid Sans Fallback",
  KaiTi: "Droid Sans Fallback",
  "楷体": "Droid Sans Fallback",
  FangSong: "Droid Sans Fallback",
  "仿宋": "Droid Sans Fallback",
  "PingFang SC": "Droid Sans Fallback",
  "Microsoft JhengHei": "Droid Sans Fallback",
  PMingLiU: "Droid Sans Fallback",
  "MS Gothic": "TakaoGothic",
  "MS Mincho": "TakaoGothic",
  Meiryo: "TakaoGothic",
  "Yu Gothic": "TakaoGothic",
  "Malgun Gothic": "NanumGothic",
  "맑은 고딕": "NanumGothic",
};

// Always available, so text in an undetected font still has glyphs
const DEFAULT_FONTS = ["Carlito", "Droid Sans Fallback"];

// Short names would match random bytes in the render data
const MIN_DETECTABLE_NAME_LENGTH = 4;

type Catalog = {
  files: string[];
  styles: Map<string, number[]>;
};

const ALL_FONTS_PATH = "sdkjs/common/AllFonts.js";

let catalogPromise: Promise<Catalog | null> | null = null;
let catalogRoot = "";
const fileCache = new Map<string, Promise<Uint8Array | null>>();

/** Base URL of the editor assets, ending in "/" */
function findAssetRoot(): string {
  const frame = document.querySelector<HTMLIFrameElement>(
    'iframe[name="frameEditor"]',
  );
  try {
    const entries = frame?.contentWindow?.performance.getEntriesByType("resource");
    for (const entry of entries ?? []) {
      const index = entry.name.indexOf(ALL_FONTS_PATH);
      if (index > 0) return entry.name.slice(0, index);
    }
  } catch {
    // Not reachable, fall back to the editor pages' folder
  }
  return new URL(`${getActiveEditorVersion().root}/`, location.href).href;
}

function readArray(source: string, key: string): unknown[] {
  const match = source.match(
    new RegExp(`window\\["${key}"\\]\\s*=\\s*(\\[[\\s\\S]*?\\]);`),
  );
  if (!match?.[1]) throw new Error(`${key} not found in AllFonts.js`);
  return JSON.parse(match[1].replace(/,\s*\]/g, "]"));
}

async function fetchCatalog(root: string): Promise<Catalog | null> {
  try {
    const resp = await fetch(root + ALL_FONTS_PATH);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const source = await resp.text();
    const files = readArray(source, "__fonts_files") as string[];
    const rows = readArray(source, "__fonts_infos") as [string, ...number[]][];
    const styles = new Map<string, number[]>();
    for (const [name, ...slots] of rows) {
      // Keep the file index of each style slot, drop the face indexes
      styles.set(name, [0, 2, 4, 6].map((i) => slots[i] ?? -1));
    }
    return { files, styles };
  } catch (err) {
    console.error("[fonts] Failed to load font catalog:", err);
    catalogPromise = null;
    return null;
  }
}

function fetchFontFile(url: string): Promise<Uint8Array | null> {
  let pending = fileCache.get(url);
  if (!pending) {
    pending = fetch(url)
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        const length = Math.min(32, bytes.length);
        for (let i = 0; i < length; i++) {
          bytes[i]! ^= XOR_KEY[i % XOR_KEY.length]!;
        }
        return bytes;
      })
      .catch((err) => {
        console.error("[fonts] Failed to load font file:", url, err);
        fileCache.delete(url);
        return null;
      });
    fileCache.set(url, pending);
  }
  return pending;
}

/** Bytes as a string of char codes 0-255, so byte patterns can use includes() */
function toByteString(bytes: Uint8Array) {
  let result = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    result += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return result;
}

function utf16le(text: string) {
  const bytes = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    bytes[i * 2] = code & 0xff;
    bytes[i * 2 + 1] = code >> 8;
  }
  return bytes;
}

/** Font names found in the data, as UTF-8 or UTF-16LE */
function findFontNames(data: Uint8Array, names: Iterable<string>) {
  const haystack = toByteString(data);
  const encoder = new TextEncoder();
  const found: string[] = [];
  for (const name of names) {
    const isAscii = [...name].every((char) => char.charCodeAt(0) < 0x80);
    if (isAscii && name.length < MIN_DETECTABLE_NAME_LENGTH) {
      continue;
    }
    if (
      haystack.includes(toByteString(encoder.encode(name))) ||
      haystack.includes(toByteString(utf16le(name)))
    ) {
      found.push(name);
    }
  }
  return found;
}

/**
 * Font files for x2t, keyed by file name, for the fonts that the document
 * data refers to plus a default set.
 */
export async function getExportFonts(
  data: Uint8Array,
): Promise<Record<string, Uint8Array>> {
  const root = findAssetRoot();
  if (!catalogPromise || catalogRoot !== root) {
    catalogRoot = root;
    catalogPromise = fetchCatalog(root);
  }
  const catalog = await catalogPromise;
  if (!catalog) return {};

  // File name in x2t -> catalog font that provides the glyphs
  const wanted = new Map<string, string>();
  for (const name of DEFAULT_FONTS) wanted.set(name, name);
  for (const name of findFontNames(data, catalog.styles.keys())) {
    wanted.set(name, name);
  }
  for (const name of findFontNames(data, Object.keys(FONT_SUBSTITUTES))) {
    wanted.set(name, FONT_SUBSTITUTES[name]!);
  }

  const fonts: Record<string, Uint8Array> = {};
  await Promise.all(
    [...wanted].flatMap(([fileName, source]) => {
      const slots = catalog.styles.get(source) ?? [];
      return slots.map(async (index, slot) => {
        const id = index >= 0 ? catalog.files[index] : undefined;
        const bytes = id ? await fetchFontFile(`${root}fonts/${id}`) : null;
        if (bytes) {
          fonts[`${fileName}${STYLE_SUFFIXES[slot]}.ttf`] = bytes;
        }
      });
    }),
  );

  // Device fonts and added font files the document uses (only those whose
  // license allows embedding), named as the document refers to them; they
  // replace any catalog substitute written above. x2t, like the editor, tells
  // fonts apart by the family name inside the file, so each file is renamed
  // to that name (e.g. "Songti TC Light", whose file says "Songti TC").
  // The open editor's font session: the catalog its font names refer to.
  const local = getMergedFonts();
  if (local) {
    const byName = new Map(
      local.families.flatMap((f) =>
        [f.name, ...f.aliases, ...(f.substitutes ?? [])].map((n) => [n, f] as const),
      ),
    );
    await Promise.all(
      findFontNames(data, byName.keys()).flatMap((name) =>
        byName.get(name)!.faces.map(async (face, slot) => {
          if (face < 0) return;
          const bytes = await getFaceBytes(face, local).catch(() => null);
          if (!bytes || !isEmbeddable(bytes)) return;
          const postscriptName = local.catalog.faces[face]?.postscriptName ?? name;
          fonts[`${name}${STYLE_SUFFIXES[slot]}.ttf`] = renameFace(bytes, name, slot, postscriptName);
        }),
      ),
    );
  }
  fonts[SELECTION_FILE] = fontSelection(fonts);
  return fonts;
}

const SELECTION_FILE = "font_selection.bin";

/**
 * x2t's font list for the files above (font_selection.bin in the font
 * folder, which x2t reads instead of scanning the folder). Scanning would
 * skip fonts with CFF outlines (.otf, e.g. PingFang, Source Han): x2t then
 * substitutes another font but keeps the editor's glyph ids, which prints
 * unrelated glyphs. Listed here, they are used and embedded as they are.
 */
export function fontSelection(fonts: Record<string, Uint8Array>) {
  const records: Uint8Array[] = [];
  for (const [file, bytes] of Object.entries(fonts)) {
    if (file === SELECTION_FILE) continue;
    const base = file.replace(/\.ttf$/, "");
    const slot = [3, 2, 1].find((i) => base.endsWith(STYLE_SUFFIXES[i]!)) ?? 0;
    const name = slot ? base.slice(0, -STYLE_SUFFIXES[slot]!.length) : base;
    records.push(
      encodeSelectRecord({
        name,
        aliases: [],
        path: file,
        bold: slot >= 2,
        italic: slot % 2 === 1,
        info: readFontInfo(bytes),
      }),
    );
  }
  const out = new Uint8Array(4 + records.reduce((n, r) => n + r.length, 0));
  new DataView(out.buffer).setInt32(0, records.length, true);
  let offset = 4;
  for (const record of records) {
    out.set(record, offset);
    offset += record.length;
  }
  return out;
}
