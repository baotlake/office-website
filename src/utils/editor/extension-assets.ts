/**
 * Editor files bundled in the browser extension, used in place of the CDN's
 * (docs/editor-versions.md, "Editor assets in the extension").
 *
 * The extension's content script (document_start) adds
 *   <meta name="office-editor-assets" content='{"v9.3.0.24-1": "chrome-extension://<id>/v9.3.0.24-1/", "x2t-3": "chrome-extension://<id>/x2t-3/"}'>
 * mapping each CDN folder it holds, exactly that build, to its base URL. The
 * site's service worker (public/sw.js, registered by utils/site-worker.ts)
 * loads those folders' files from there, each one it lacks (fonts, help) from
 * the CDN; any other folder still loads from the CDN.
 *
 * Off with localStorage "office-extension-assets" = "off", to rule the
 * extension's files out when something breaks.
 */

const META_NAME = "office-editor-assets";
export const EXTENSION_ASSETS_SWITCH = "office-extension-assets";
const SWITCH_KEY = EXTENSION_ASSETS_SWITCH;

let cached: Record<string, string> | null = null;

/** Folder name → base URL (ending in "/") of what the extension holds. */
export function getExtensionAssets(): Record<string, string> {
  if (cached) return cached;
  const assets: Record<string, string> = {};
  if (typeof document === "undefined" || typeof document.querySelector !== "function") return assets;
  try {
    if (localStorage.getItem(SWITCH_KEY) === "off") return (cached = assets);
  } catch {
    // Storage blocked: the switch can't be read, so it's on
  }
  const content = document.querySelector<HTMLMetaElement>(`meta[name="${META_NAME}"]`)?.content;
  if (!content) return assets; // not cached: the tag may come later
  try {
    const parsed = JSON.parse(content) as Record<string, unknown>;
    for (const [folder, base] of Object.entries(parsed)) {
      if (typeof base === "string" && /^(chrome|moz|safari-web)-extension:\/\/[^/]+\//.test(base)) {
        assets[folder] = base.endsWith("/") ? base : base + "/";
      }
    }
  } catch (error) {
    console.warn("[extension-assets] unreadable", META_NAME, error);
  }
  return (cached = assets);
}

/** The extension's base URL for a CDN folder (e.g. "v9.3.0.24-1"), if it holds it. */
export function getExtensionAssetBase(folder: string | undefined): string | null {
  if (!folder) return null;
  return getExtensionAssets()[folder.replace(/^\/|\/$/g, "")] ?? null;
}

