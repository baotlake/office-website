/**
 * Downloads the editor's files ahead of time, into the HTTP cache, so the
 * editor page finds them there.
 *
 * The editor page (ONLYOFFICE web-apps) loads its files one after another:
 * api.js → index.html → app.js → sdk-all-min.js → sdk-all.js → fonts.wasm.
 * Fetching them here, all at once, turns that chain into one wait.
 *
 * Plain fetch(), body read: the editor frame's <script> and fetch() loads
 * then come from the disk cache, and one made while ours is still
 * downloading waits for it instead of downloading again (checked in Chrome
 * 2026-12-06; a <link rel=preload> in this page is not reused by the
 * frame's scripts). The asset host sends Access-Control-Allow-Origin: *.
 *
 * The files are not changed: ONLYOFFICE's service worker caches them by
 * folder name, cache-first (see project notes on local fonts).
 */
import { DocumentType } from "./types";
import { API_JS, PRELOAD_HTML } from "./utils";
import { getActiveEditorVersion, getEditorAssetBase, type EditorVersion } from "./versions";

/** The sdkjs folder and web-apps app of each kind of editor */
const EDITORS: Record<DocumentType, { sdk: string; app: string; css?: string[] }> = {
  [DocumentType.Word]: { sdk: "word", app: "documenteditor" },
  [DocumentType.Cell]: { sdk: "cell", app: "spreadsheeteditor", css: ["sdkjs/cell/css/main.css"] },
  [DocumentType.Slide]: { sdk: "slide", app: "presentationeditor" },
  [DocumentType.Draw]: { sdk: "visio", app: "visioeditor" },
  // The PDF editor runs on the word sdk (there is no sdkjs/pdf bundle)
  [DocumentType.Pdf]: { sdk: "word", app: "pdfeditor" },
};

/** Files every editor loads, in the order the editor page needs them */
const COMMON = [
  "web-apps/vendor/requirejs/require.js",
  "web-apps/vendor/jquery/jquery.min.js",
  "web-apps/vendor/socketio/socket.io.min.js",
  "web-apps/vendor/xregexp/xregexp-all-min.js",
  "sdkjs/common/AllFonts.js",
  "sdkjs/common/libfont/engine/fonts.js",
  "sdkjs/common/libfont/engine/fonts.wasm",
  "sdkjs/common/Charts/ChartStyles.js",
  "sdkjs/common/Images/cursors/svg.json",
  "themes.json",
];

/** The files of one kind of editor, the ones it waits for first first */
export function editorFiles(type: DocumentType) {
  const { sdk, app, css = [] } = EDITORS[type] ?? EDITORS[DocumentType.Word];
  const main = `web-apps/apps/${app}/main/`;
  return [
    `${main}resources/css/app.css`,
    ...css,
    `${main}app.js`,
    `sdkjs/${sdk}/sdk-all-min.js`,
    `sdkjs/${sdk}/sdk-all.js`,
    `${main}code.js`,
  ];
}

export function commonFiles() {
  return COMMON;
}

const assetBases = new Map<string, Promise<string>>();

/**
 * Where the editor's files of `version` are served from: the <base href>
 * of its pages (a CDN on the hosted site), or its asset folder itself
 * (Docker). Read once from a small editor page, then remembered.
 */
export function getAssetBase(version: EditorVersion = getActiveEditorVersion()): Promise<string> {
  const root = version.root;
  let assetBase = assetBases.get(root);
  if (assetBase) return assetBase;
  assetBase = (async () => {
    const key = `office-editor-asset-base:${root}`;
    const fallback = `${location.origin}${root}/`;
    try {
      const stored = localStorage.getItem(key);
      if (stored) return stored;
    } catch {
      // Storage blocked: read it each time
    }
    try {
      const response = await fetch(root + PRELOAD_HTML);
      // Not remembered from an error page (e.g. during a deploy)
      if (!response.ok) return fallback;
      const html = await response.text();
      const href = /<base\s+href="([^"]+)"/i.exec(html)?.[1];
      const base = href
        ? new URL(href.replace(/web-apps\/apps\/api\/documents\/?$/, ""), location.href).href
        : fallback;
      try {
        localStorage.setItem(key, base);
      } catch {
        // Not remembered: read again next time
      }
      return base;
    } catch {
      return fallback;
    }
  })();
  assetBases.set(root, assetBase);
  return assetBase;
}

type Priority = "high" | "low" | "auto";

interface Download {
  done: Promise<void>;
  controller: AbortController;
  /** Started ahead of need (home page): stopped when an editor opens */
  background: boolean;
}

const downloads = new Map<string, Download>();

/** Downloads a file into the HTTP cache; once per page, failures ignored. */
function download(url: string, priority: Priority, background: boolean, signal?: AbortSignal) {
  const existing = downloads.get(url);
  if (existing) {
    // Now needed: no longer stopped with the background ones
    if (!background) existing.background = false;
    return existing.done;
  }
  const controller = new AbortController();
  const forget = () => {
    // Stopped or failed: the editor loads it itself; may be tried again.
    // Forgotten at once, so that a new request doesn't reuse a stopped one.
    if (downloads.get(url)?.controller === controller) downloads.delete(url);
  };
  controller.signal.addEventListener("abort", forget, { once: true });
  signal?.addEventListener("abort", () => controller.abort(), { once: true });
  const done = fetch(url, { priority, signal: controller.signal } as RequestInit)
    .then((response) => response.arrayBuffer())
    .then(() => undefined, forget);
  downloads.set(url, { done, controller, background });
  return done;
}

/** Downloads `files` (paths under the asset folder), all at once. */
export async function warmFiles(
  files: string[],
  {
    priority = "auto",
    background = false,
    signal,
    version,
  }: { priority?: Priority; background?: boolean; signal?: AbortSignal; version?: EditorVersion } = {},
) {
  // Files the browser extension holds are read from it: nothing to download
  if (getEditorAssetBase(version ?? getActiveEditorVersion())) return;
  const base = await getAssetBase(version);
  if (signal?.aborted) return;
  await Promise.all(files.map((file) => download(base + file, priority, background, signal)));
}

/**
 * Downloads the editor's api.js (served with the site, not from the asset
 * folder): an editor page needs it before its editor's first screen.
 */
export function warmApiScript({
  background = false,
  version = getActiveEditorVersion(),
}: { background?: boolean; version?: EditorVersion } = {}) {
  return download(new URL(version.root + API_JS, location.href).href, "high", background);
}

/**
 * Downloads what the editor for `type` needs, ahead of the editor page.
 * For an editor being opened (not `background`), background downloads of
 * other editors' files stop: they would share the connection with it.
 */
export async function warmEditor(
  type: DocumentType,
  options: { priority?: Priority; background?: boolean; signal?: AbortSignal; version?: EditorVersion } = {},
) {
  const files = [...editorFiles(type), ...commonFiles()];
  if (!options.background) {
    const base = await getAssetBase(options.version);
    const needed = new Set(files.map((file) => base + file));
    // The editor page loads api.js too
    needed.add(new URL((options.version ?? getActiveEditorVersion()).root + API_JS, location.href).href);
    for (const [url, entry] of downloads) {
      if (entry.background && !needed.has(url)) entry.controller.abort();
    }
  }
  return warmFiles(files, options);
}

/**
 * The editor that asked for its files is gone (closed, or rebuilt): its
 * downloads go on, but the next editor may stop them like background ones.
 * (Stopping them here would make a rebuilt editor start them again.)
 */
export function releaseEditorDownloads() {
  for (const entry of downloads.values()) entry.background = true;
}

/** Whether the connection is one to spare: no data saver, not 2G. */
export function canPrefetchMore() {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (!connection) return true;
  return !connection.saveData && !/(^|-)2g$/.test(connection.effectiveType ?? "");
}
