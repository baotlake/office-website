/**
 * Registers the site's service worker (public/sw.js), which loads the
 * editor's files from the browser extension when it holds them, else from the
 * CDN, and caches them (docs/editor-versions.md, "Next design").
 *
 * Talking to the worker:
 * - The extension's folders (extension-assets.ts) go in the worker's URL,
 *   sorted: known when it starts, and kept across restarts. Another set (the
 *   extension installed, another browser) registers again, which installs
 *   the worker anew; so only this, which rarely changes, goes there.
 * - A page that doesn't find the extension's tag keeps a worker registered
 *   with it, until MISSING_LIMIT page loads in a row don't find it (the
 *   extension removed, not updating): files it can't give fall back to the
 *   CDN meanwhile. The switch ("office-extension-assets" = "off") applies at
 *   once.
 * - Messages after it is active: {type: "keep", folders} (caches to keep),
 *   {type: "debug", on} (localStorage "office-sw-debug" = "1": log where each
 *   editor file came from; until the worker restarts).
 * - localStorage "office-sw" = "off": no worker (unregistered).
 * - ONLYOFFICE's own worker (document_editor_service_worker.js, registered
 *   by editor pages of deployed folders before this) is unregistered; the
 *   site's worker reads what it cached.
 */
import { EXTENSION_ASSETS_SWITCH, getExtensionAssets } from "./editor/extension-assets";
import { listEditorVersions } from "./editor/versions";

const SCRIPT = "/sw.js";
const OFF_KEY = "office-sw";
const DEBUG_KEY = "office-sw-debug";
const MISSING_KEY = "office-sw-extension-missing";
/** Page loads in a row without the extension's tag before the worker drops it */
export const MISSING_LIMIT = 3;
const ONLYOFFICE_WORKER = "document_editor_service_worker.js";

type Folders = Record<string, string>;

let registering: Promise<ServiceWorkerRegistration | null> | null = null;

function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSetting(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not remembered
  }
}

/** The worker's URL: the extension's folders, sorted (the same set, the same URL) */
export function workerUrl(extension: Folders): string {
  const folders = Object.keys(extension).sort();
  if (!folders.length) return SCRIPT;
  const sorted = Object.fromEntries(folders.map((folder) => [folder, extension[folder]]));
  return `${SCRIPT}?${new URLSearchParams({ ext: JSON.stringify(sorted) })}`;
}

/** The extension's folders in a registered worker's URL */
export function foldersInUrl(scriptUrl: string): Folders {
  try {
    return JSON.parse(new URL(scriptUrl).searchParams.get("ext") || "{}") as Folders;
  } catch {
    return {};
  }
}

/**
 * The folders to register with. `found`: this page's tag; `registered`: the
 * worker's (null: none); `missing`: earlier page loads in a row without the
 * tag; `off`: the extension's files switched off.
 */
export function chooseFolders(
  found: Folders,
  registered: Folders | null,
  missing: number,
  off: boolean,
): { folders: Folders; missing: number } {
  if (off || Object.keys(found).length) return { folders: found, missing: 0 };
  const kept = registered && Object.keys(registered).length ? registered : null;
  if (!kept) return { folders: {}, missing: 0 };
  // Not seen this time: keep it for a few page loads (an update, a slow start)
  return missing + 1 >= MISSING_LIMIT ? { folders: {}, missing: 0 } : { folders: kept, missing: missing + 1 };
}

/** Folders whose caches are kept: every version's site and CDN folders, x2t */
export function keptFolders(): string[] {
  const folders = new Set<string>();
  for (const version of listEditorVersions()) {
    for (const folder of [...Object.values(version.roots), version.assets, version.x2t]) {
      const name = folder?.replace(/^\/|\/$/g, "");
      if (name) folders.add(name);
    }
  }
  return [...folders];
}

function scriptOf(registration: ServiceWorkerRegistration): string {
  return (registration.active ?? registration.waiting ?? registration.installing)?.scriptURL ?? "";
}

async function register(): Promise<ServiceWorkerRegistration | null> {
  const container = navigator.serviceWorker;
  const registrations = await container.getRegistrations();
  for (const registration of registrations) {
    if (scriptOf(registration).endsWith(ONLYOFFICE_WORKER)) void registration.unregister();
  }
  const ours = registrations.filter((registration) => {
    const script = scriptOf(registration);
    return script && new URL(script).pathname === SCRIPT;
  });
  if (readSetting(OFF_KEY) === "off") {
    await Promise.all(ours.map((registration) => registration.unregister()));
    return null;
  }

  const current = ours[0] ? scriptOf(ours[0]) : null;
  const { folders, missing } = chooseFolders(
    getExtensionAssets(),
    current ? foldersInUrl(current) : null,
    Number(readSetting(MISSING_KEY)) || 0,
    readSetting(EXTENSION_ASSETS_SWITCH) === "off",
  );
  writeSetting(MISSING_KEY, missing ? String(missing) : null);
  // The same URL as registered: nothing happens. updateViaCache "none": a
  // new sw.js is found even if a cache kept the old one.
  const registration = await container.register(workerUrl(folders), { scope: "/", updateViaCache: "none" });
  void container.ready.then((ready) => {
    ready.active?.postMessage({ type: "keep", folders: keptFolders() });
    ready.active?.postMessage({ type: "debug", on: readSetting(DEBUG_KEY) === "1" });
  });
  return registration;
}

/** Registers the worker once per page load. Never throws. */
export function registerSiteWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  registering ??= register().catch((error) => {
    console.warn("[sw] not registered:", error);
    return null;
  });
  return registering;
}

/**
 * Waits (at most `timeout` ms in all) for the worker to be active, so the
 * editor frame opened next is handled by it: on the first visit too. A page
 * the worker already handles doesn't wait: its frames are handled too, and
 * registering again there was seen not to finish for over 12 s (Chromium,
 * opening the editor a second time).
 * A worker registered with other folders (the extension changed) takes over
 * once active. Never throws.
 */
export async function siteWorkerReady(timeout = 2000): Promise<boolean> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  const controller = navigator.serviceWorker.controller;
  if (controller && new URL(controller.scriptURL).pathname === SCRIPT) {
    void registerSiteWorker();
    return true;
  }
  return Promise.race([
    registerSiteWorker().then((registration) =>
      !registration ? false : registration.active ? true : navigator.serviceWorker.ready.then(() => true),
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeout)),
  ]);
}
