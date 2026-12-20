/**
 * Fonts installed on the user's device, made available to the editor.
 *
 * The web editor only knows the fonts in its catalog (sdkjs/common/AllFonts.js,
 * generated on the server). With the Local Font Access API
 * (window.queryLocalFonts, Chromium desktop) we extend that catalog in the
 * browser: nothing is uploaded, the font files never leave the device.
 *
 * It relies only on the editor's data formats (unchanged from sdkjs v8.3 to
 * v10.0), not on its minified code:
 *  - AllFonts.js globals `__fonts_files`, `__fonts_infos` and the
 *    `g_fonts_selection_bin` records (CFontSelect, format version 2), extended
 *    by accessors installed on the editor frame's window by the parent page
 *    before the frame navigates (the initial about:blank window is reused);
 *  - font files requested with XHR as <fonts>/<id>, first 32 bytes XORed;
 *  - the font list thumbnails, fonts_thumbnail*.png.bin (alpha RLE, see
 *    font-thumbnails.ts).
 */
import { arrangeRows, getThumbnailRows, rowId, rowSizeForRatio, type ThumbnailItem } from "./font-thumbnails";
import { listAddedFonts } from "./user-fonts";
import { isEastAsian, type FontSelectInfo } from "./font-file";
import {
  fontPromptPending,
  localFontsPermission,
  localFontsSupported,
  trackFontPrompt,
  whenFontPromptSettled,
} from "./local-fonts-prompt";

export {
  localFontsPermission,
  localFontsSupported,
  watchLocalFontsPermission,
  whenFontPromptSettled,
} from "./local-fonts-prompt";

/** A face from queryLocalFonts(), or one of a font file the user added. */
type FontData = {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob(): Promise<Blob>;
  /** Set for faces of added font files: the file's id. */
  addedFile?: string;
  /** Family names in other languages, read from an added file. */
  aliases?: string[];
  /** Fonts a font library font stands in for (e.g. SimSun): see buildCatalog. */
  substitutes?: string[];
};

type LocalFontWindow = Window & {
  queryLocalFonts?: (options?: { postscriptNames?: string[] }) => Promise<FontData[]>;
};

export type LocalFontFamily = {
  name: string;
  /** Other names documents may use for this font (e.g. 微软雅黑). */
  aliases: string[];
  /** Face index per style slot: regular, italic, bold, bold italic. */
  faces: [number, number, number, number];
  /** From font files the user added: replaces device and editor fonts of the same name. */
  added?: boolean;
  /**
   * Names of fonts this one stands in for (font library, e.g. SimSun for
   * Noto Serif SC): ones no other font here has. Kept apart from `aliases`,
   * which name the font itself (the font list shows the first one).
   */
  substitutes?: string[];
};

export type LocalFontCatalog = { faces: FontData[]; families: LocalFontFamily[] };

const XOR_KEY = [0xa0, 0x66, 0xd6, 0x20, 0x14, 0x96, 0x47, 0xfa, 0x95, 0x69, 0xb8, 0x50, 0xb0, 0x41, 0x49, 0x48];
const FILE_PREFIX = "local_font_";

/**
 * Localized names of common Chinese, Japanese and Korean fonts on macOS and
 * Windows (queryLocalFonts() only gives English names). Documents often store
 * these names, and the editor shows the first one to CJK users.
 */
const ALIASES: Record<string, string[]> = {
  // Windows, Chinese
  "Microsoft YaHei": ["微软雅黑", "微軟雅黑"],
  "Microsoft YaHei UI": ["微软雅黑 UI"],
  "Microsoft JhengHei": ["微軟正黑體", "微软正黑体"],
  "Microsoft JhengHei UI": ["微軟正黑體 UI"],
  SimSun: ["宋体", "宋體"],
  NSimSun: ["新宋体", "新宋體"],
  SimHei: ["黑体", "黑體"],
  KaiTi: ["楷体", "楷體"],
  FangSong: ["仿宋"],
  DengXian: ["等线", "等線"],
  LiSu: ["隶书"],
  YouYuan: ["幼圆"],
  PMingLiU: ["新細明體"],
  MingLiU: ["細明體"],
  "DFKai-SB": ["標楷體"],
  STXihei: ["华文细黑"],
  STZhongsong: ["华文中宋"],
  STXingkai: ["华文行楷"],
  STLiti: ["华文隶书"],
  STXinwei: ["华文新魏"],
  STCaiyun: ["华文彩云"],
  STHupo: ["华文琥珀"],
  FZShuTi: ["方正舒体"],
  FZYaoti: ["方正姚体"],
  // macOS, Chinese
  "PingFang SC": ["苹方-简", "蘋方-簡"],
  "PingFang TC": ["蘋方-繁", "苹方-繁"],
  "PingFang HK": ["蘋方-港", "苹方-港"],
  "PingFang MO": ["蘋方-澳", "苹方-澳"],
  "Songti SC": ["宋体-简"],
  "Songti TC": ["宋體-繁"],
  "Heiti SC": ["黑体-简"],
  "Heiti TC": ["黑體-繁"],
  "Kaiti SC": ["楷体-简"],
  "Kaiti TC": ["楷體-繁"],
  "Baoli SC": ["报隶-简"],
  "Baoli TC": ["報隸-繁"],
  "Libian SC": ["隶变-简"],
  "Libian TC": ["隸變-繁"],
  "Xingkai SC": ["行楷-简"],
  "Xingkai TC": ["行楷-繁"],
  "Yuanti SC": ["圆体-简"],
  "Yuanti TC": ["圓體-繁"],
  "Weibei SC": ["魏碑-简"],
  "Weibei TC": ["魏碑-繁"],
  "Lantinghei SC": ["兰亭黑-简"],
  "Lantinghei TC": ["蘭亭黑-繁"],
  "Hannotate SC": ["手札体-简"],
  "Hannotate TC": ["手札體-繁"],
  "HanziPen SC": ["翩翩体-简"],
  "HanziPen TC": ["翩翩體-繁"],
  "Wawati SC": ["娃娃体-简"],
  "Wawati TC": ["娃娃體-繁"],
  "Yuppy SC": ["雅痞-简"],
  "Yuppy TC": ["雅痞-繁"],
  "LingWai SC": ["凌慧体-简"],
  "LingWai TC": ["凌慧體-繁"],
  STHeiti: ["华文黑体"],
  STSong: ["华文宋体"],
  STKaiti: ["华文楷体"],
  STFangsong: ["华文仿宋"],
  "Hiragino Sans GB": ["冬青黑体简体中文"],
  "Hiragino Sans CNS": ["冬青黑體繁體中文"],
  "Apple LiGothic": ["蘋果儷中黑"],
  "Apple LiSung": ["蘋果儷細宋"],
  "LiHei Pro": ["儷黑 Pro"],
  "LiSong Pro": ["儷宋 Pro"],
  // Adobe / Google
  "Source Han Sans SC": ["思源黑体"],
  "Source Han Sans TC": ["思源黑體"],
  "Source Han Serif SC": ["思源宋体"],
  "Source Han Serif TC": ["思源宋體"],
  // Japanese
  "Yu Gothic": ["游ゴシック"],
  "Yu Mincho": ["游明朝"],
  YuKyokasho: ["游教科書体"],
  Meiryo: ["メイリオ"],
  "MS Gothic": ["ＭＳ ゴシック"],
  "MS PGothic": ["ＭＳ Ｐゴシック"],
  "MS Mincho": ["ＭＳ 明朝"],
  "MS PMincho": ["ＭＳ Ｐ明朝"],
  "Hiragino Sans": ["ヒラギノ角ゴシック"],
  "Hiragino Kaku Gothic ProN": ["ヒラギノ角ゴ ProN"],
  "Hiragino Mincho ProN": ["ヒラギノ明朝 ProN"],
  "Hiragino Maru Gothic ProN": ["ヒラギノ丸ゴ ProN"],
  "BIZ UDGothic": ["BIZ UDゴシック"],
  "BIZ UDMincho": ["BIZ UD明朝"],
  "Toppan Bunkyu Gothic": ["凸版文久ゴシック"],
  "Toppan Bunkyu Mincho": ["凸版文久明朝"],
  Klee: ["クレー"],
  // Korean
  "Malgun Gothic": ["맑은 고딕"],
  Batang: ["바탕"],
  BatangChe: ["바탕체"],
  Gulim: ["굴림"],
  GulimChe: ["굴림체"],
  Dotum: ["돋움"],
  DotumChe: ["돋움체"],
  Gungsuh: ["궁서"],
  "Apple SD Gothic Neo": ["애플 SD 산돌고딕 Neo"],
  AppleGothic: ["애플고딕"],
  AppleMyungjo: ["애플명조"],
  "Nanum Gothic": ["나눔고딕"],
  "Nanum Myeongjo": ["나눔명조"],
  "Nanum Pen Script": ["나눔손글씨 펜"],
  "Nanum Brush Script": ["나눔손글씨 붓"],
};

/**
 * Localized names of a family. Families split off by weight (e.g. "Songti TC
 * Light") get the base family's names with the same suffix ("宋體-繁 Light").
 */
export function familyAliases(name: string): string[] {
  if (ALIASES[name]) return [...ALIASES[name]];
  for (let cut = name.lastIndexOf(" "); cut > 0; cut = name.lastIndexOf(" ", cut - 1)) {
    const base = ALIASES[name.slice(0, cut)];
    if (base) return base.map((alias) => alias + name.slice(cut));
  }
  return [];
}

// ---------------------------------------------------------------------------
// Catalog

const REGULAR_WORDS = new Set(["", "regular", "normal", "book", "roman", "plain", "standard", "upright"]);

/** Maps a face to its family name (incl. non-standard weights) and style slot. */
export function classifyFace(family: string, style: string): { name: string; slot: 0 | 1 | 2 | 3 } {
  const italic = /\b(italic|oblique|kursiv|inclined)\b/i.test(style);
  const rest = style
    .replace(/\b(italic|oblique|kursiv|inclined)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const lower = rest.toLowerCase();
  const bold = lower === "bold";
  const variant = REGULAR_WORDS.has(lower) || bold ? "" : rest;
  return {
    name: variant ? `${family} ${variant}` : family,
    slot: ((bold ? 2 : 0) + (italic ? 1 : 0)) as 0 | 1 | 2 | 3,
  };
}

/** The order of the editor's font catalog (AllFonts.js): case-insensitive, by code unit. */
export function compareFontNames(a: string, b: string) {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Merges `added` into the sorted `existing` names. Returns the order as
 * indexes: ≥ 0 an existing entry, < 0 added entry -i - 1. Existing entries
 * keep their order (even if not sorted); each added one goes before the
 * first existing name that sorts after it.
 */
export function mergeFontOrder(existing: string[], added: string[]) {
  const layout: number[] = [];
  let j = 0;
  existing.forEach((name, i) => {
    while (j < added.length && compareFontNames(added[j]!, name) < 0) layout.push(-++j);
    layout.push(i);
  });
  while (j < added.length) layout.push(-++j);
  return layout;
}

/**
 * Groups faces into families. Faces of added font files come first and win:
 * a device family with the same name is left out entirely.
 */
export function buildCatalog(faces: FontData[]): LocalFontCatalog {
  const byName = new Map<string, LocalFontFamily>();
  faces.forEach((face, index) => {
    if (!face.family) return;
    const { name, slot } = classifyFace(face.family, face.style || "");
    const key = name.toLowerCase();
    let family = byName.get(key);
    if (!family) {
      family = { name, aliases: face.addedFile ? [] : familyAliases(name), faces: [-1, -1, -1, -1], added: !!face.addedFile };
      byName.set(key, family);
    }
    if (family.added && !face.addedFile) return;
    for (const alias of face.aliases ?? []) if (!family.aliases.includes(alias)) family.aliases.push(alias);
    for (const name of face.substitutes ?? []) {
      family.substitutes ??= [];
      if (!family.substitutes.includes(name)) family.substitutes.push(name);
    }
    if (family.faces[slot] === -1) family.faces[slot] = index;
  });
  const families = [...byName.values()];
  // A real font of that name comes first (the editor takes the first font
  // with a matching name): a substitute only names a font no one else does.
  const taken = new Set(families.flatMap((f) => [f.name, ...f.aliases]).map((n) => n.toLowerCase()));
  for (const family of families) {
    if (!family.substitutes) continue;
    family.substitutes = family.substitutes.filter((name) => {
      const key = name.toLowerCase();
      if (taken.has(key)) return false;
      taken.add(key);
      return true;
    });
  }
  // The editor expects a regular face; fall back to whatever the family has.
  for (const family of families) {
    if (family.faces[0] === -1) family.faces[0] = family.faces.find((i) => i >= 0)!;
  }
  families.sort((a, b) => compareFontNames(a.name, b.name));
  return { faces, families };
}

// State lives on the page (window) so a re-evaluated module (dev HMR) keeps it.
type State = {
  /** Added font files' faces and device faces (catalog = both, added first). */
  addedFaces?: FontData[];
  deviceFaces?: FontData[];
  catalog: LocalFontCatalog | null;
  /** The font session of the editor opened last (its font list). */
  merged: Merged | null;
  /** Recent editor font sessions by id, as named in their font file ids. */
  sessions?: Map<number, Merged>;
  /** Outcome of the last read, for diagnosis (window.__officeLocalFonts.lastLoad). */
  lastLoad?: { at: number; permission: string; visibility: string; faces?: number; ms?: number; error?: string };
  /** Font files the editor requested (postscript names), for diagnosis. */
  served?: string[];
};
const state: State = ((globalThis as unknown as { __officeLocalFonts?: State }).__officeLocalFonts ??= {
  catalog: null,
  merged: null,
});

export function getLocalFontCatalog() {
  return state.catalog;
}

function rebuildCatalog() {
  const faces = [...(state.addedFaces ?? []), ...(state.deviceFaces ?? [])];
  catalogBytes = new Map(); // face indexes refer to the new list
  state.catalog = faces.length ? buildCatalog(faces) : null;
}

/** Reads the font files the user added (IndexedDB) into the catalog. */
export async function loadAddedFonts() {
  const files = await listAddedFonts();
  state.addedFaces = files.flatMap((file) =>
    file.faces.map((face) => ({
      family: face.family,
      style: face.style,
      fullName: face.fullName,
      postscriptName: face.postscriptName,
      aliases: [...face.aliases, ...(file.library?.aliases ?? [])],
      substitutes: file.library?.substitutes,
      addedFile: file.id,
      blob: async () => file.blob,
    })),
  );
  rebuildCatalog();
  return files.length;
}

/**
 * Resolves once the page is visible: Chrome refuses queryLocalFonts() in a
 * hidden page ("SecurityError: Page needs to be visible"), e.g. a document
 * opened in a background tab.
 */
export function whenPageVisible(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") return Promise.resolve();
  return new Promise((resolve) => {
    const onChange = () => {
      if (document.visibilityState === "hidden") return;
      document.removeEventListener("visibilitychange", onChange);
      resolve();
    };
    document.addEventListener("visibilitychange", onChange);
  });
}

/**
 * Fonts for the editor about to open: added font files always, device
 * fonts when `device` is set (needs an existing permission grant; waits for
 * the page to be visible).
 */
export async function prepareEditorFonts({ device }: { device: boolean }) {
  await Promise.all([
    loadAddedFonts().catch((error) => console.warn("[fonts] could not read added fonts:", error)),
    device ? whenPageVisible().then(() => loadLocalFonts()) : Promise.resolve(),
  ]);
  if (!device && state.deviceFaces?.length) {
    state.deviceFaces = [];
    rebuildCatalog();
  }
  return state.catalog;
}

/**
 * Reads the device's fonts into the catalog. Prompts for permission when
 * needed, which requires a user gesture; pass prompt=false to only use an
 * existing grant. Returns the device fonts alone (null when none).
 */
export function loadLocalFonts({ prompt = false } = {}): Promise<LocalFontCatalog | null> {
  if (!prompt) return readLocalFonts(false);
  // A prompt is open already (another switch or card): read the fonts once
  // it is answered instead of asking twice.
  if (fontPromptPending()) return whenFontPromptSettled().then(() => readLocalFonts(false));
  return trackFontPrompt(readLocalFonts(true));
}

async function readLocalFonts(prompt: boolean): Promise<LocalFontCatalog | null> {
  if (!localFontsSupported()) {
    console.info("[local-fonts] not supported by this browser");
    return null;
  }
  const permission = await localFontsPermission();
  const load: NonNullable<State["lastLoad"]> = { at: Date.now(), permission, visibility: globalThis.document?.visibilityState ?? "unknown" };
  state.lastLoad = load;
  if (!prompt && permission !== "granted") {
    console.info(`[local-fonts] skipped: permission is "${permission}"`);
    return null;
  }
  try {
    const t0 = performance.now();
    const faces = await (window as LocalFontWindow).queryLocalFonts!();
    load.faces = faces.length;
    load.ms = Math.round(performance.now() - t0);
    state.deviceFaces = faces;
    rebuildCatalog();
    console.info(
      `[local-fonts] ${faces.length} faces, ${state.catalog?.families.length ?? 0} families (${Math.round(performance.now() - t0)} ms)`,
    );
  } catch (error) {
    console.warn("[local-fonts] queryLocalFonts failed:", error);
    load.error = String(error);
    state.deviceFaces = [];
    rebuildCatalog();
    return null;
  }
  // Enabled from the settings: draw the font list previews meanwhile.
  if (prompt && state.catalog) void prepareFontThumbnails();
  return state.deviceFaces.length ? buildCatalog(state.deviceFaces) : null;
}

// ---------------------------------------------------------------------------
// Editor catalog hooks (run when the editor page loads AllFonts.js)

/** A catalog with the bytes read from it: indexes stay valid together. */
type FontSource = { catalog: LocalFontCatalog; bytes: Map<number, Promise<Uint8Array>> };

/**
 * One editor page's fonts: the catalog as it was when the page read its font
 * list, frozen, so a later catalog refresh (e.g. device fonts arriving after
 * the editor opened without them) can't change what its local_font ids mean.
 */
type Merged = FontSource & {
  id: number;
  /**
   * Order of the merged __fonts_infos (= font list sprite rows): ≥ 0 an
   * original entry, < 0 added family -i - 1.
   */
  layout: number[];
  families: LocalFontFamily[];
  /** A catalog font file id, served instead of a device font that can't be read. */
  fallbackFile?: string;
  /** Extended font list sprites by URL, for this editor page. */
  sprites?: Map<string, Promise<Uint8Array<ArrayBuffer>>>;
};

export function getMergedFonts() {
  return state.merged;
}

let catalogBytes = new Map<number, Promise<Uint8Array>>();

/** The current catalog (settings page, previews drawn ahead of time). */
function currentSource(): FontSource | null {
  return state.catalog ? { catalog: state.catalog, bytes: catalogBytes } : null;
}

let sessionCounter = 0;
const MAX_SESSIONS = 4;

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text: string) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** A CFontSelect record (g_fonts_selection_bin, format version 2). */
export function encodeSelectRecord(r: {
  name: string;
  aliases: string[];
  path: string;
  bold: boolean;
  italic: boolean;
  /** Read from the font when available (font substitution uses it); zeros otherwise. */
  info?: FontSelectInfo;
}) {
  const info = r.info;
  const enc = new TextEncoder();
  const parts: number[] = [];
  const long = (v: number) => parts.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  const short = (v: number) => parts.push(v & 0xff, (v >>> 8) & 0xff);
  const str = (s: string) => {
    const b = enc.encode(s);
    long(b.length);
    parts.push(...b);
  };
  long(0); // record length, patched below
  str(r.name);
  long(r.aliases.length);
  r.aliases.forEach(str);
  str(r.path);
  long(0); // face index (files are served as single fonts)
  long(r.italic ? 1 : 0);
  long(r.bold ? 1 : 0);
  long(info?.fixed ? 1 : 0);
  long(10); // panose
  for (let i = 0; i < 10; i++) parts.push(info?.panose[i] ?? 0);
  for (let i = 0; i < 6; i++) long(info?.ranges[i] ?? 0); // unicode + code page ranges
  short(info?.weight ?? (r.bold ? 700 : 400));
  short(info?.width ?? 5);
  short(info?.familyClass ?? 0);
  short(info?.format ?? 0);
  short(info?.avgCharWidth ?? 0);
  short(info?.ascent ?? 0);
  short(info?.descent ?? 0);
  short(info?.lineGap ?? 0);
  short(info?.xHeight ?? 0);
  short(info?.capHeight ?? 0);
  short(info?.fsType ?? 0);
  const bytes = Uint8Array.from(parts);
  new DataView(bytes.buffer).setInt32(0, bytes.length, true);
  return bytes;
}

const fileId = (session: number, faceIndex: number) => `${FILE_PREFIX}${session}_${faceIndex}`;

/**
 * Drops the CFontSelect records of the given font names (lower case) from a
 * g_fonts_selection_bin; each record starts with its byte length and name.
 */
export function removeSelectRecords(bin: Uint8Array, names: Set<string>) {
  if (!names.size) return bin;
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const decoder = new TextDecoder();
  const count = view.getInt32(0, true);
  const kept: Uint8Array[] = [];
  let p = 4;
  for (let i = 0; i < count; i++) {
    const length = p + 8 <= bin.length ? view.getInt32(p, true) : 0;
    if (length < 8 || p + length > bin.length) return bin; // unexpected layout: leave it alone
    const nameLength = view.getInt32(p + 4, true);
    const name = decoder.decode(bin.subarray(p + 8, p + 8 + nameLength));
    if (!names.has(name.toLowerCase())) kept.push(bin.subarray(p, p + length));
    p += length;
  }
  const out = new Uint8Array(4 + kept.reduce((n, r) => n + r.length, 0) + (bin.length - p));
  let o = 4;
  for (const record of kept) {
    out.set(record, o);
    o += record.length;
  }
  out.set(bin.subarray(p), o);
  new DataView(out.buffer).setInt32(0, kept.length, true);
  return out;
}

/**
 * Extends the editor's font catalog in `win` (an editor page) while
 * AllFonts.js assigns it. Called by the editor page on the frame's window
 * right after DocsAPI.DocEditor inserts the frame (before it navigates).
 */
export function installFontHooks(win: Window) {
  const local = state.catalog;
  if (!local?.families.length) {
    console.info("[local-fonts] editor opened without device fonts");
    return false;
  }
  const session: Merged = { id: ++sessionCounter, catalog: local, bytes: new Map(), layout: [], families: [] };
  state.sessions ??= new Map();
  state.sessions.set(session.id, session);
  for (const id of [...state.sessions.keys()].slice(0, -MAX_SESSIONS)) state.sessions.delete(id);
  const w = win as unknown as Record<string, unknown>;
  let fileBase = -1;
  let fallbackFile: string | undefined;
  let added: LocalFontFamily[] = [];
  let replacedNames = new Set<string>();
  // The editor's own font names (lower case), from __fonts_infos
  let editorNames = new Set<string>();
  /** New row of each original __fonts_infos row (rows move when fonts are sorted in). */
  let movedTo: number[] | null = null;

  const trap = (key: string, transform: (value: unknown) => unknown) => {
    let current: unknown;
    Object.defineProperty(w, key, {
      configurable: true,
      enumerable: true,
      get: () => current,
      set: (value) => {
        try {
          current = transform(value);
        } catch (error) {
          console.warn(`[local-fonts] could not extend ${key}:`, error);
          current = value;
        }
      },
    });
  };

  trap("__fonts_files", (value) => {
    const files = value as string[];
    fileBase = files.length;
    fallbackFile = files[0];
    return files.concat(local.faces.map((_, i) => fileId(session.id, i)));
  });

  trap("__fonts_infos", (value) => {
    const infos = value as unknown[][];
    if (fileBase < 0) return infos;
    const existing = new Map(infos.map((row, i) => [String(row[0]).toLowerCase(), i]));
    editorNames = new Set(existing.keys());
    // Device fonts fill gaps; added font files also replace editor fonts.
    added = local.families.filter((f) => f.added || !existing.has(f.name.toLowerCase()));
    const rows = added.map((f) => [f.name, ...f.faces.flatMap((face) => [face < 0 ? -1 : fileBase + face, 0])]);
    const replaced = new Map<number, number>(); // catalog row → added family
    const inserted: number[] = [];
    added.forEach((f, j) => {
      const row = existing.get(f.name.toLowerCase());
      if (row === undefined) inserted.push(j);
      else replaced.set(row, j);
    });
    replacedNames = new Set([...replaced.keys()].map((row) => String(infos[row]![0]).toLowerCase()));
    // Sorted in with the catalog's own fonts, so the font list stays one A–Z
    // list; replaced fonts keep their place.
    const order = mergeFontOrder(
      infos.map((row) => String(row[0])),
      inserted.map((j) => added[j]!.name),
    );
    movedTo = [];
    order.forEach((i, row) => i >= 0 && (movedTo![i] = row));
    const layout = order.map((i) => (i < 0 ? -inserted[-i - 1]! - 1 : replaced.has(i) ? -replaced.get(i)! - 1 : i));
    Object.assign(session, { layout, families: added, fallbackFile });
    state.merged = session;
    console.info(
      `[local-fonts] ${added.length} families added to the editor (${replaced.size} replacing editor fonts, ${local.families.length - added.length} device fonts already built in)`,
    );
    return layout.map((i) => (i < 0 ? rows[-i - 1]! : infos[i]!));
  });

  // [first code point, last code point, __fonts_infos row] triples: the
  // fallback font per script, e.g. CJK → WenQuanYi Zen Hei. Follow the moved rows.
  trap("__fonts_ranges", (value) => {
    if (!movedTo || !Array.isArray(value)) return value;
    const moved = movedTo;
    return (value as number[]).map((v, i) => (i % 3 === 2 ? (moved[v] ?? v) : v));
  });

  trap("g_fonts_selection_bin", (value) => {
    if (typeof value !== "string" || !value || !added.length) return value;
    const original = removeSelectRecords(fromBase64(value), replacedNames);
    const records: Uint8Array[] = [];
    for (const family of added) {
      family.faces.forEach((face, slot) => {
        if (face < 0 || (slot > 0 && face === family.faces[0])) return;
        records.push(
          encodeSelectRecord({
            name: family.name,
            // Substitutes the editor has a font of its own for stay with that font
            aliases: [
              ...family.aliases,
              ...(family.substitutes ?? []).filter((name) => !editorNames.has(name.toLowerCase())),
            ],
            path: fileId(session.id, face),
            bold: slot >= 2,
            italic: slot % 2 === 1,
          }),
        );
      });
    }
    const size = records.reduce((n, r) => n + r.length, original.length);
    const out = new Uint8Array(size);
    out.set(original);
    let offset = original.length;
    for (const record of records) {
      out.set(record, offset);
      offset += record.length;
    }
    const view = new DataView(out.buffer);
    view.setInt32(0, view.getInt32(0, true) + records.length, true);
    return toBase64(out);
  });
  return true;
}

// ---------------------------------------------------------------------------
// Font files

/**
 * sfnt data of face `faceIndex` of `source` (an editor's font session, by
 * default the current catalog); faces of a .ttc collection are extracted.
 */
export function getFaceBytes(faceIndex: number, source: FontSource | null = currentSource()): Promise<Uint8Array> {
  const face = source?.catalog.faces[faceIndex];
  if (!source || !face) return Promise.reject(new Error(`No local font #${faceIndex}`));
  let pending = source.bytes.get(faceIndex);
  if (!pending) {
    pending = face
      .blob()
      .then((blob) => blob.arrayBuffer())
      .then((buffer) => extractFace(new Uint8Array(buffer), face.postscriptName));
    pending.catch(() => source.bytes.delete(faceIndex));
    source.bytes.set(faceIndex, pending);
  }
  return pending;
}

const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

function readPostscriptName(b: Uint8Array, view: DataView, tables: Map<string, [number, number]>) {
  const name = tables.get("name");
  if (!name) return "";
  const [start] = name;
  const count = view.getUint16(start + 2);
  const strings = start + view.getUint16(start + 4);
  for (let i = 0; i < count; i++) {
    const rec = start + 6 + i * 12;
    const platform = view.getUint16(rec);
    if (view.getUint16(rec + 6) !== 6) continue;
    const length = view.getUint16(rec + 8);
    const offset = strings + view.getUint16(rec + 10);
    if (platform === 3 || platform === 0) {
      let s = "";
      for (let j = 0; j < length; j += 2) s += String.fromCharCode(view.getUint16(offset + j));
      return s;
    }
    if (platform === 1) return String.fromCharCode(...b.subarray(offset, offset + length));
  }
  return "";
}

function tableDirectory(view: DataView, offset: number) {
  const tables = new Map<string, [number, number]>();
  const count = view.getUint16(offset + 4);
  const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  for (let i = 0; i < count; i++) {
    const rec = offset + 12 + i * 16;
    tables.set(tag(b, rec), [view.getUint32(rec + 8), view.getUint32(rec + 12)]);
  }
  return { sfntVersion: view.getUint32(offset), tables };
}

/** For a .ttc collection, rebuilds the face named `postscriptName` as a single font. */
export function extractFace(bytes: Uint8Array, postscriptName: string): Uint8Array {
  if (bytes.length < 12 || tag(bytes, 0) !== "ttcf") return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(8);
  let chosen: ReturnType<typeof tableDirectory> | null = null;
  for (let i = 0; i < count; i++) {
    const dir = tableDirectory(view, view.getUint32(12 + i * 4));
    if (!chosen) chosen = dir;
    if (readPostscriptName(bytes, view, dir.tables) === postscriptName) {
      chosen = dir;
      break;
    }
  }
  if (!chosen) return bytes;
  const entries = [...chosen.tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const header = 12 + entries.length * 16;
  const size = entries.reduce((n, [, [, len]]) => n + ((len + 3) & ~3), header);
  const out = new Uint8Array(size);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, chosen.sfntVersion);
  ov.setUint16(4, entries.length);
  const log2 = Math.floor(Math.log2(entries.length));
  ov.setUint16(6, 16 * 2 ** log2);
  ov.setUint16(8, log2);
  ov.setUint16(10, entries.length * 16 - 16 * 2 ** log2);
  let offset = header;
  entries.forEach(([name, [start, length]], i) => {
    const rec = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[rec + j] = name.charCodeAt(j);
    ov.setUint32(rec + 8, offset);
    ov.setUint32(rec + 12, length);
    out.set(bytes.subarray(start, start + length), offset);
    offset += (length + 3) & ~3;
  });
  return out;
}

/** A single font (sfnt) made of `tables`, in tag order. */
function buildSfnt(sfntVersion: number, tables: [string, Uint8Array][]) {
  const entries = [...tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const header = 12 + entries.length * 16;
  const size = entries.reduce((n, [, data]) => n + ((data.length + 3) & ~3), header);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, sfntVersion);
  view.setUint16(4, entries.length);
  const log2 = Math.floor(Math.log2(entries.length));
  view.setUint16(6, 16 * 2 ** log2);
  view.setUint16(8, log2);
  view.setUint16(10, entries.length * 16 - 16 * 2 ** log2);
  let offset = header;
  entries.forEach(([name, data], i) => {
    const rec = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[rec + j] = name.charCodeAt(j);
    view.setUint32(rec + 8, offset);
    view.setUint32(rec + 12, data.length);
    out.set(data, offset);
    offset += (data.length + 3) & ~3;
  });
  return out;
}

const STYLE_NAMES = ["Regular", "Italic", "Bold", "Bold Italic"];

/** A Windows/Unicode English name table with the given records. */
function nameTable(records: [number, string][]) {
  const strings = records.map(([, value]) => {
    const b = new Uint8Array(value.length * 2);
    for (let i = 0; i < value.length; i++) {
      b[i * 2] = value.charCodeAt(i) >> 8;
      b[i * 2 + 1] = value.charCodeAt(i) & 0xff;
    }
    return b;
  });
  const head = 6 + records.length * 12;
  const out = new Uint8Array(head + strings.reduce((n, b) => n + b.length, 0));
  const view = new DataView(out.buffer);
  view.setUint16(2, records.length);
  view.setUint16(4, head);
  let offset = 0;
  records.forEach(([id], i) => {
    const rec = 6 + i * 12;
    view.setUint16(rec, 3);
    view.setUint16(rec + 2, 1);
    view.setUint16(rec + 4, 0x409);
    view.setUint16(rec + 6, id);
    view.setUint16(rec + 8, strings[i]!.length);
    view.setUint16(rec + 10, offset);
    out.set(strings[i]!, head + offset);
    offset += strings[i]!.length;
  });
  return out;
}

/**
 * The font with its own names set to the catalog's: the editor shapes text
 * by the family name inside the file (FreeType family_name), so a face listed
 * as its own family (e.g. "Songti TC Light", whose file says family
 * "Songti TC", style "Light") must say so too, or the editor uses the glyphs
 * of the regular face. Other tables are kept.
 */
export function renameFace(bytes: Uint8Array, family: string, slot: number, postscriptName: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || tag(bytes, 0) === "ttcf") return bytes;
  const { sfntVersion, tables } = tableDirectory(view, 0);
  if (!tables.has("name")) return bytes;
  const style = STYLE_NAMES[slot] ?? "Regular";
  const parts: [string, Uint8Array][] = [];
  for (const [name, [start, length]] of tables) {
    if (start + length > bytes.length) return bytes;
    parts.push([name, name === "name" ? new Uint8Array() : bytes.subarray(start, start + length)]);
  }
  const names = nameTable([
    [1, family],
    [2, style],
    [4, style === "Regular" ? family : `${family} ${style}`],
    [6, postscriptName],
    [16, family],
    [17, style],
  ]);
  return buildSfnt(sfntVersion, parts.map(([name, data]) => [name, name === "name" ? names : data]));
}

/** Family name and style slot under which the catalog lists a face. */
function faceListing(catalog: LocalFontCatalog, faceIndex: number) {
  for (const family of catalog.families) {
    const slot = family.faces.indexOf(faceIndex);
    if (slot >= 0) return { family: family.name, slot };
  }
  return null;
}

/** OS/2 fsType: may the font be embedded in exported documents (PDF)? */
export function isEmbeddable(bytes: Uint8Array) {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const os2 = tableDirectory(view, 0).tables.get("OS/2");
    if (!os2) return true;
    const fsType = view.getUint16(os2[0] + 8);
    return (fsType & 0x000f) !== 0x0002; // 2 = restricted license embedding
  } catch {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Requests from the editor (via the XHR proxy)

const FONT_FILE = new RegExp(`/${FILE_PREFIX}(\\d+)_(\\d+)$`);
const THUMBNAILS = /\/fonts_thumbnail[^/]*\.png\.bin$/;
const EAST_ASIAN_SPRITE = /\/fonts_thumbnail_ea[^/]*\.png\.bin$/;

/**
 * web-apps uses the East Asian font list sprite (localized names) only for
 * the UI languages "zh", "ja" and "ko" exactly, not "zh-CN" or "zh-TW",
 * while the font names it shows are localized for all of them. Chinese UIs
 * get the East Asian sprite too, so names and previews agree.
 */
function spriteUrl(url: string) {
  if (EAST_ASIAN_SPRITE.test(url) || !/^zh\b/i.test(globalThis.document?.documentElement.lang ?? "")) return url;
  return url.replace(/\/fonts_thumbnail([^/]*\.png\.bin)$/, "/fonts_thumbnail_ea$1");
}

export async function handleLocalFontRequest(req: Request): Promise<Response | null> {
  const { pathname } = new URL(req.url);
  const file = FONT_FILE.exec(pathname);
  if (file) {
    // Resolved in the font session of the editor that listed this id.
    const session = state.sessions?.get(Number(file[1]));
    const index = Number(file[2]);
    (state.served ??= []).push(session?.catalog.faces[index]?.postscriptName ?? file[0]!);
    try {
      if (!session) throw new Error(`Unknown font session in ${file[0]}`);
      const face = await getFaceBytes(index, session);
      const listing = faceListing(session.catalog, index);
      const renamed = listing
        ? renameFace(face, listing.family, listing.slot, session.catalog.faces[index]!.postscriptName)
        : face;
      // A copy: the XOR below must not touch the cached face.
      const bytes = (renamed === face ? face.slice() : renamed) as Uint8Array<ArrayBuffer>;
      for (let i = 0; i < Math.min(32, bytes.length); i++) bytes[i]! ^= XOR_KEY[i % 16]!;
      return new Response(bytes, { status: 200, headers: { "Content-Type": "application/octet-stream" } });
    } catch (error) {
      // The editor treats a missing font file as fatal ("Fonts are not
      // loaded"); serve a catalog font so the text just uses other glyphs.
      console.warn("[local-fonts] serving a fallback font:", error);
      const fallback = session?.fallbackFile ?? state.merged?.fallbackFile;
      if (fallback) {
        const res = await fetch(req.url.replace(FONT_FILE, `/${fallback}`)).catch(() => null);
        if (res?.ok) return new Response(await res.arrayBuffer(), { status: 200 });
      }
      return new Response(null, { status: 404 });
    }
  }
  const merged = state.merged;
  if (THUMBNAILS.test(pathname)) {
    const url = spriteUrl(req.url);
    if (!merged?.families.length) return url === req.url ? null : fetch(url);
    const res = await fetch(url);
    if (!res.ok) return res;
    const original = new Uint8Array(await res.arrayBuffer());
    try {
      return new Response(await extendThumbnails(url, original, merged), { status: 200 });
    } catch (error) {
      // The font list is already in merged order: keep the sprite in that
      // order too (added fonts without preview), never the original order.
      console.warn("[local-fonts] thumbnails:", error);
      return new Response(blankAddedRows(original, merged.layout), { status: 200 });
    }
  }
  return null;
}

/**
 * The name the editor shows CJK users: like sdkjs CheckNamesForInterface, the
 * first alias when it is written in CJK script.
 */
function eastAsianLabel(family: LocalFontFamily) {
  const alias = family.aliases[0];
  return alias && isEastAsian(alias) && !isEastAsian(family.name) ? alias : family.name;
}

function thumbnailItem(family: LocalFontFamily, eastAsian: boolean, source: FontSource): ThumbnailItem {
  const index = family.faces[0];
  const face = source.catalog.faces[index]!;
  const label = eastAsian ? eastAsianLabel(family) : family.name;
  if (face.addedFile) {
    return {
      key: `added:${face.addedFile}:${face.postscriptName}`,
      label,
      source: async () => (await getFaceBytes(index, source)).slice().buffer,
    };
  }
  const quote = (name: string) => `local("${name.replace(/["\\]/g, "\\$&")}")`;
  return {
    key: `local:${face.postscriptName}`,
    label,
    source: `${quote(face.postscriptName)}, ${quote(face.fullName)}`,
  };
}

/** Rows the font list may show (each font, by English and CJK name): cached rows of others are dropped. */
function availableKeys(...sources: (FontSource | null)[]) {
  const ids = new Set<string>();
  for (const source of sources) {
    for (const family of source?.catalog.families ?? []) {
      for (const eastAsian of [false, true]) {
        const item = thumbnailItem(family, eastAsian, source!);
        ids.add(rowId(item.key, item.label));
      }
    }
  }
  return ids;
}

/**
 * Appends a row per added family to the font list sprite: the family name
 * drawn in that font (via CSS local(), no font bytes needed). Rows come from
 * the IndexedDB cache when possible; the result is kept for the page session.
 */
function extendThumbnails(url: string, original: Uint8Array, merged: Merged) {
  merged.sprites ??= new Map();
  let sprite = merged.sprites.get(url);
  if (!sprite) {
    const view = new DataView(original.buffer, original.byteOffset, original.byteLength);
    const eastAsian = EAST_ASIAN_SPRITE.test(url);
    sprite = getThumbnailRows(
      merged.families.map((family) => thumbnailItem(family, eastAsian, merged)),
      view.getInt32(0),
      view.getInt32(4),
      availableKeys(merged, currentSource()),
    ).then((rows) => arrangeRows(original, merged.layout, rows));
    merged.sprites.set(url, sprite);
    sprite.catch(() => merged.sprites?.delete(url));
  }
  return sprite;
}

/**
 * The sprite in merged order with empty rows for the added fonts; if even the
 * original can't be split into rows, an empty sprite with one row per font.
 */
function blankAddedRows(original: Uint8Array, layout: number[]) {
  try {
    return arrangeRows(original, layout, []);
  } catch {
    const header = new Uint8Array(12);
    header.set(original.subarray(0, 8)); // row width and height; no rows
    return arrangeRows(header, layout.map(() => -1), []);
  }
}

/**
 * Draws the font list previews of every device font ahead of time (for the
 * screen's pixel ratio), so the editor finds them cached. Runs in the
 * background after the user enables device fonts.
 */
export async function prepareFontThumbnails() {
  const source = currentSource();
  const families = source?.catalog.families;
  if (!source || !families?.length || typeof OffscreenCanvas === "undefined") return;
  const { width, height } = rowSizeForRatio(window.devicePixelRatio || 1);
  const eastAsian = /^(zh|ja|ko)\b/i.test(document.documentElement.lang);
  try {
    await getThumbnailRows(
      families.map((family) => thumbnailItem(family, eastAsian, source)),
      width,
      height,
      availableKeys(source, state.merged),
    );
  } catch (error) {
    console.warn("[local-fonts] could not prepare font list previews:", error);
  }
}
