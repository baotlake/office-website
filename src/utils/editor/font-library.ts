/**
 * The font library: open-source fonts the user can install from the
 * settings, for fonts documents use that this device and the editor don't
 * have (宋体, 仿宋_GB2312, MS 明朝, Segoe UI…). See docs/font-library.md.
 *
 * Installing downloads the files and stores them like font files the user
 * adds (user-fonts.ts), tagged with the library font: its other names, and
 * the fonts it stands in for, which apply only where no font has that name
 * (local-fonts.ts buildCatalog). Nothing is downloaded until the user asks.
 *
 * Files are the publishers' own, unchanged. They are served from this site
 * (public/fonts/v1/, a folder never changed once deployed: a new batch gets a
 * new folder) or, with a full URL, from another CDN that allows CORS.
 */
import type { LibraryTag, StoredFontFile } from "./font-store";

export type LibraryFontFile = {
  /** Relative to FONT_LIBRARY_BASE, or a full URL (the host must allow CORS). */
  url: string;
  /** Bytes, shown before installing. */
  size: number;
};

export type LibraryFont = {
  id: string;
  /** Family name in the files. */
  family: string;
  /** Name in the font's own script, shown in place of `family` (e.g. 思源宋体). */
  localName?: string;
  /** Script the font is for: the user's own comes first in the list. */
  script: "zh" | "ja" | "latin";
  /** Other names of the same font, as documents may use them. */
  aliases: string[];
  /** Fonts it stands in for, shown to the user too. */
  substitutes: string[];
  files: LibraryFontFile[];
  license: string;
  /** The publisher's page. */
  source: string;
};

export const FONT_LIBRARY_BASE = "/fonts/v1/";

export const FONT_LIBRARY: LibraryFont[] = [
  {
    id: "noto-serif-sc",
    family: "Noto Serif SC",
    localName: "思源宋体",
    script: "zh",
    aliases: ["思源宋体", "Source Han Serif SC", "Source Han Serif CN", "Noto Serif CJK SC"],
    substitutes: ["宋体", "SimSun", "新宋体", "NSimSun", "华文宋体", "STSong", "华文中宋", "STZhongsong", "Songti SC", "宋体-简"],
    files: [
      { url: "NotoSerifSC-Regular.ttf", size: 14785412 },
      { url: "NotoSerifSC-Bold.ttf", size: 14784324 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/noto/specimen/Noto+Serif+SC",
  },
  {
    id: "noto-sans-sc",
    family: "Noto Sans SC",
    localName: "思源黑体",
    script: "zh",
    aliases: ["思源黑体", "Source Han Sans SC", "Source Han Sans CN", "Noto Sans CJK SC"],
    substitutes: [
      "黑体", "SimHei", "微软雅黑", "Microsoft YaHei", "Microsoft YaHei UI", "等线", "DengXian",
      "华文黑体", "STHeiti", "华文细黑", "STXihei", "苹方-简", "PingFang SC",
    ],
    files: [
      { url: "NotoSansSC-Regular.ttf", size: 10540644 },
      { url: "NotoSansSC-Bold.ttf", size: 10530408 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/noto/specimen/Noto+Sans+SC",
  },
  {
    id: "zhuque-fangsong",
    family: "Zhuque Fangsong (technical preview)",
    localName: "朱雀仿宋",
    script: "zh",
    aliases: ["朱雀仿宋", "Zhuque Fangsong"],
    substitutes: ["仿宋", "FangSong", "仿宋_GB2312", "FangSong_GB2312", "华文仿宋", "STFangsong"],
    files: [{ url: "ZhuqueFangsong-Regular.ttf", size: 8824084 }],
    license: "OFL-1.1",
    source: "https://github.com/TrionesType/zhuque",
  },
  {
    id: "lxgw-wenkai-gb-lite",
    family: "LXGW WenKai GB Lite",
    localName: "霞鹜文楷 GB 轻便版",
    script: "zh",
    aliases: [],
    substitutes: ["楷体", "KaiTi", "楷体_GB2312", "KaiTi_GB2312", "华文楷体", "STKaiti", "Kaiti SC", "楷体-简"],
    files: [{ url: "LXGWWenKaiGBLite-Regular.ttf", size: 14191220 }],
    license: "OFL-1.1",
    source: "https://github.com/lxgw/LxgwWenkaiGB-Lite",
  },
  {
    id: "biz-udmincho",
    family: "BIZ UDMincho",
    localName: "BIZ UD明朝",
    script: "ja",
    aliases: ["BIZ UD明朝"],
    substitutes: ["ＭＳ 明朝", "MS Mincho", "ＭＳ Ｐ明朝", "MS PMincho", "游明朝", "Yu Mincho", "ヒラギノ明朝 ProN", "Hiragino Mincho ProN"],
    files: [
      { url: "BIZUDMincho-Regular.ttf", size: 5791320 },
      { url: "BIZUDMincho-Bold.ttf", size: 6672588 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/specimen/BIZ+UDMincho",
  },
  {
    id: "biz-udgothic",
    family: "BIZ UDGothic",
    localName: "BIZ UDゴシック",
    script: "ja",
    aliases: ["BIZ UDゴシック"],
    substitutes: [
      "ＭＳ ゴシック", "MS Gothic", "ＭＳ Ｐゴシック", "MS PGothic", "メイリオ", "Meiryo",
      "游ゴシック", "Yu Gothic", "ヒラギノ角ゴ ProN", "Hiragino Kaku Gothic ProN",
    ],
    files: [
      { url: "BIZUDGothic-Regular.ttf", size: 4407868 },
      { url: "BIZUDGothic-Bold.ttf", size: 4378560 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/specimen/BIZ+UDGothic",
  },
  {
    id: "selawik",
    family: "Selawik",
    script: "latin",
    aliases: [],
    substitutes: ["Segoe UI"],
    files: [
      { url: "Selawik-Regular.ttf", size: 44224 },
      { url: "Selawik-Bold.ttf", size: 44068 },
    ],
    license: "OFL-1.1",
    source: "https://github.com/microsoft/Selawik",
  },
  {
    id: "eb-garamond",
    family: "EB Garamond",
    script: "latin",
    aliases: [],
    substitutes: ["Garamond"],
    files: [
      { url: "EBGaramond-Regular.ttf", size: 389868 },
      { url: "EBGaramond-Italic.ttf", size: 339240 },
      { url: "EBGaramond-Bold.ttf", size: 392040 },
      { url: "EBGaramond-BoldItalic.ttf", size: 341916 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/specimen/EB+Garamond",
  },
  {
    id: "inconsolata",
    family: "Inconsolata",
    script: "latin",
    aliases: [],
    substitutes: ["Consolas"],
    files: [
      { url: "Inconsolata-Regular.ttf", size: 93856 },
      { url: "Inconsolata-Bold.ttf", size: 94252 },
    ],
    license: "OFL-1.1",
    source: "https://fonts.google.com/specimen/Inconsolata",
  },
];

export const libraryFontSize = (font: LibraryFont) => font.files.reduce((n, f) => n + f.size, 0);

export function libraryFileUrl(file: LibraryFontFile) {
  return new URL(file.url, new URL(FONT_LIBRARY_BASE, location.origin)).href;
}

/** Library fonts in the order to show: the user's script first, then as listed. */
export function sortLibraryFonts(fonts: LibraryFont[], locale: string) {
  const script = /^zh/i.test(locale) ? "zh" : /^ja/i.test(locale) ? "ja" : null;
  return [...fonts].sort((a, b) => Number(b.script === script) - Number(a.script === script));
}

/** Ids of the library fonts with every file installed. */
export function installedLibraryFonts(stored: StoredFontFile[]) {
  const count = new Map<string, number>();
  for (const file of stored) {
    if (file.library) count.set(file.library.id, (count.get(file.library.id) ?? 0) + 1);
  }
  return new Set(FONT_LIBRARY.filter((font) => (count.get(font.id) ?? 0) >= font.files.length).map((f) => f.id));
}

// ---------------------------------------------------------------------------
// Installs in progress: kept here, so leaving the settings page doesn't lose
// them and coming back shows their progress.

export type InstallState = { status: "downloading"; loaded: number; total: number } | { status: "failed" };

const installs = new Map<string, InstallState>();
const listeners = new Set<() => void>();
let snapshot: ReadonlyMap<string, InstallState> = new Map();

function setInstall(id: string, state: InstallState | null) {
  if (state) installs.set(id, state);
  else installs.delete(id);
  snapshot = new Map(installs);
  for (const listener of listeners) listener();
}

/** For useSyncExternalStore. */
export function subscribeInstalls(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallsSnapshot() {
  return snapshot;
}

export class LibraryInstallError extends Error {
  constructor(readonly font: LibraryFont, options?: { cause?: unknown }) {
    super(`could not install ${font.family}`, options);
  }
}

async function download(url: string, onBytes: (n: number) => void) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    onBytes(bytes.length);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes(value.length);
  }
  return new Blob(chunks as BlobPart[]);
}

/**
 * Downloads and stores a library font's files, once per font at a time.
 * Nothing is stored until every file has downloaded: a failure leaves the
 * font as it was (not installed), to try again.
 */
export async function installLibraryFont(font: LibraryFont) {
  if (installs.get(font.id)?.status === "downloading") return;
  const total = libraryFontSize(font);
  let loaded = 0;
  setInstall(font.id, { status: "downloading", loaded, total });
  try {
    const files: File[] = [];
    for (const file of font.files) {
      const url = libraryFileUrl(file);
      const data = await download(url, (n) => {
        loaded += n;
        setInstall(font.id, { status: "downloading", loaded: Math.min(loaded, total), total });
      });
      files.push(new File([data], decodeURIComponent(new URL(url).pathname.split("/").pop() || font.id), { type: "font/ttf" }));
    }
    const { addFontFiles } = await import("./user-fonts");
    const library: LibraryTag = { id: font.id, aliases: font.aliases, substitutes: font.substitutes };
    const result = await addFontFiles(files, { library });
    if (result.failed.length) throw new Error(result.failed.map((f) => `${f.name}: ${f.reason}`).join(", "));
    setInstall(font.id, null);
  } catch (error) {
    console.warn("[font-library] could not install", font.id, error);
    setInstall(font.id, { status: "failed" });
    throw new LibraryInstallError(font, { cause: error });
  }
}

/** Removes a library font's files (and any failed state). */
export async function removeLibraryFont(font: LibraryFont) {
  const { listAddedFonts, removeAddedFont } = await import("./user-fonts");
  for (const file of await listAddedFonts()) {
    if (file.library?.id === font.id) await removeAddedFont(file.id);
  }
  setInstall(font.id, null);
}
