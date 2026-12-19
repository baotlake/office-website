/**
 * Editor versions: the ONLYOFFICE assets and the x2t converter that go with
 * them.
 *
 * Each version has its own asset folder (its pages on this site, which may
 * load the heavy files from a CDN through their <base href>), and an x2t
 * build that reads and writes the same binary format as its sdkjs.
 *
 * A document is opened with one version and keeps it: a draft's edits are
 * changes recorded by that version's editor, which another version may not
 * replay. The active version is the one of the document being edited.
 */
import { useAppStore } from "@/store";
import { getExtensionAssetBase } from "./extension-assets";

/** The CDNs editor files are deployed to: cf = Cloudflare, eo = EdgeOne */
export type EditorCdn = "cf" | "eo";

export interface EditorVersion {
  /** Stored with drafts and settings, e.g. "9.3" */
  id: string;
  /**
   * The site's folder of this version's editor pages for this site's CDN
   * (see roots), e.g. "/v9.3.0.24-2-cf"
   */
  root: string;
  /**
   * The site's folders of the editor pages, one per CDN their <base href>
   * points to (office-editor/scripts/copy_web_files.ts). A CDN missing here:
   * the cf pages.
   */
  roots: Partial<Record<EditorCdn, string>> & { cf: string };
  /**
   * The CDN folder the pages load the editor's files from, the same on every
   * CDN, e.g. "v9.3.0.24-1" (the browser extension may hold the same build:
   * see getEditorAssetBase).
   */
  assets: string;
  /** The folder of the matching x2t build (x2t.js, x2t.wasm), e.g. "/x2t-3/" */
  x2t: string;
}

/** Sites that load the editor's files from EdgeOne (Asia-Pacific); any other: Cloudflare */
const EDGEONE_SITES = ["o.ziziyi.com"];
/** localStorage: "cf" or "eo" in place of the site's own (testing) */
const CDN_KEY = "office-editor-cdn";

/** The CDN this site loads the editor's files from */
export function getSiteCdn(): EditorCdn {
  try {
    const chosen = localStorage.getItem(CDN_KEY);
    if (chosen === "cf" || chosen === "eo") return chosen;
  } catch {
    // No storage: the site's own
  }
  const host = typeof location === "undefined" ? "" : location.hostname;
  return EDGEONE_SITES.includes(host) ? "eo" : "cf";
}

type VersionEntry = Omit<EditorVersion, "root">;

const ENTRIES: VersionEntry[] = [
  {
    id: "9.3",
    roots: {
      cf: "/v9.3.0.24-2-cf", // https://office-editor.ziziyi.com
      eo: "/v9.3.0.24-2-eo", // https://docs-eo.ziziyi.com
    },
    assets: "v9.3.0.24-1",
    // Never changed once deployed: a new x2t build gets a new folder
    x2t: "/x2t-3/",
  },
  {
    id: "10.0",
    // ONLYOFFICE 10.0.0 (build 169), from the DocumentServer image
    // (office-editor/scripts/extract_image.sh)
    roots: {
      cf: "/v10.0.0.169-1-cf", // https://office-editor-v10.ziziyi.com
      eo: "/v10.0.0.169-1-eo", // https://docs-v10-eo.ziziyi.com
    },
    assets: "v10.0.0.169-1",
    // No x2t is built for v10: the 9.3 one (see docs/editor-versions.md)
    x2t: "/x2t-3/",
  },
];

const cdn = getSiteCdn();
const VERSIONS: EditorVersion[] = ENTRIES.map((entry, index) => ({
  ...entry,
  root:
    // Docker builds set the folder of the assets they copy in
    (index === 0 && import.meta.env.VITE_APP_ROOT) || entry.roots[cdn] || entry.roots.cf,
}));

export const DEFAULT_EDITOR_VERSION = VERSIONS[0]!.id;

export function listEditorVersions(): readonly EditorVersion[] {
  return VERSIONS;
}

/**
 * The version with id `id`; the default one for none (drafts from before
 * versions were recorded were made with it) or for one this build no longer
 * has.
 */
export function getEditorVersion(id?: string | null): EditorVersion {
  return VERSIONS.find((version) => version.id === id) ?? VERSIONS[0]!;
}

/** The version new documents open with: the user's setting, else the default. */
export function getPreferredEditorVersion(): EditorVersion {
  return getEditorVersion(useAppStore.getState().editorVersion || DEFAULT_EDITOR_VERSION);
}

let active = VERSIONS[0]!;

/** The version of the document being edited (set by the editor server). */
export function getActiveEditorVersion(): EditorVersion {
  return active;
}

export function setActiveEditorVersion(version: EditorVersion) {
  active = version;
}

/**
 * Where the browser extension holds this version's editor files, if it does
 * (the same build as the CDN folder). The site's service worker (public/sw.js)
 * loads them from there; the site itself only needs to know (warm.ts).
 */
export function getEditorAssetBase(version: EditorVersion): string | null {
  return getExtensionAssetBase(version.assets);
}
