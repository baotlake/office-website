/*
 * The site's service worker (docs/editor-versions.md, "Next design").
 *
 * Only the editor's files are handled; every other request is left to the
 * browser (no respondWith). Editor files:
 *   - on a CDN (https://*.ziziyi.com/<folder>/{web-apps,sdkjs,fonts,…}/…):
 *     the browser extension's copy when it holds the file, else the CDN;
 *   - on the site: the version folders' pages (/v…/…) and x2t (/x2t-N/…):
 *     x2t from the extension too when it holds it.
 * Editor folders never change once deployed: cache-first, one cache per
 * folder. Files from the extension are not cached (already local).
 *
 * Registered by the site (src/utils/site-worker.ts) as
 *   /sw.js?ext=<JSON {folder: extension base}>
 * (only that: another URL installs the worker anew). Messages from the site:
 * see the "message" listener.
 * Anything unexpected: the request goes to the network as usual.
 */

const params = new URL(self.location.href).searchParams;
const EXTENSION_BASE = /^(chrome|moz|safari-web)-extension:\/\/[^/]+\//;
/** CDN folder (or x2t folder) → the extension's base for it */
const extension = readExtension(params.get("ext"));
/** Set by a message from the site, until the worker restarts */
let debug = false;

const CDN_HOST = /(^|\.)ziziyi\.com$/;
// Editor folders never change once deployed: on a CDN "v<version>-<N>", on
// the site "v<version>-<N>-<cdn>" (one per CDN their pages point to; the
// legacy "v9.3.0.24-1" has no suffix). Other folders (the plugins host's
// "/v9/") may change: not ours.
const EDITOR_PATH = /^\/(v\d+(?:\.\d+)+-\d+)\/((?:web-apps|sdkjs|fonts|sdkjs-plugins|dictionaries)\/.*)$/;
const SITE_EDITOR_PATH = /^\/(v\d+(?:\.\d+)+-\d+(?:-[a-z]{2})?)\/(.+)$/;
const X2T_PATH = /^\/(x2t-\d+)\/(.+)$/;
const CACHE_PREFIX = "editor-files:";
/** ONLYOFFICE's own worker cached CDN files here, keyed by URL */
const OLD_CACHE_PREFIX = "document_editor_static_";
/** Site pages change between builds of the same folder name only in development */
const DEV = self.location.hostname === "localhost" || self.location.hostname === "127.0.0.1";

function readExtension(value) {
  const map = {};
  try {
    const parsed = JSON.parse(value || "{}");
    for (const [folder, base] of Object.entries(parsed)) {
      if (typeof base === "string" && EXTENSION_BASE.test(base) && /^[\w.-]+$/.test(folder)) {
        map[folder] = base.endsWith("/") ? base : base + "/";
      }
    }
  } catch {
    // No extension then
  }
  return map;
}

/** Where editor files came from since the worker started (for tests and debugging) */
const stats = (self.__editorFileStats = { extension: 0, cache: 0, network: 0, fallback: 0 });

function log(...args) {
  if (debug) console.log("[sw]", ...args);
}

/**
 * What a request is: { folder, path, key, cacheable, remote } or null (not
 * ours). `folder` names the cache and the extension's copy; `path` is
 * relative to it; `key` (the URL without its query: static files) is the
 * cache key.
 */
function classify(request) {
  if (request.method !== "GET" || request.headers.has("range")) return null;
  const url = new URL(request.url);
  const key = url.origin + url.pathname;
  if (url.origin === self.location.origin) {
    const x2t = X2T_PATH.exec(url.pathname);
    if (x2t) return { folder: x2t[1], path: x2t[2], key, cacheable: true };
    const site = SITE_EDITOR_PATH.exec(url.pathname);
    // The site's copies of the pages: no extension copy (another folder name)
    if (site) return { folder: site[1], path: null, key, cacheable: !DEV };
    return null;
  }
  if (url.protocol !== "https:" || !CDN_HOST.test(url.hostname)) return null;
  const cdn = EDITOR_PATH.exec(url.pathname);
  if (!cdn) return null;
  return { folder: cdn[1], path: decodeURIComponent(cdn[2]), key, cacheable: true, remote: true };
}

/** The extension's file list of a folder (files.json), once per worker start */
const fileLists = new Map();
function extensionHas(folder, path) {
  const base = extension[folder];
  if (!base || !path) return Promise.resolve(false);
  if (!fileLists.has(folder)) {
    fileLists.set(
      folder,
      fetch(base + "files.json")
        .then((response) => (response.ok ? response.json() : null))
        .then((list) => (Array.isArray(list) ? new Set(list) : null))
        .catch(() => null),
    );
  }
  // No list: try the file (a missing one fails fast, locally)
  return fileLists.get(folder).then((list) => (list ? list.has(path) : true));
}

async function fromExtension(folder, path) {
  const response = await fetch(extension[folder] + path);
  if (!response.ok) throw new Error(`${response.status}`);
  // A response of the request's own URL: a worker script or a module must
  // not come from the extension's
  return new Response(response.body, { status: 200, headers: response.headers });
}

let storageCheck = null;
/** Stop caching when storage is nearly full (as ONLYOFFICE's worker) */
function storageHealthy() {
  if (!storageCheck) {
    storageCheck = (navigator.storage?.estimate?.() ?? Promise.resolve(null))
      .then((estimate) => !estimate?.quota || (estimate.usage ?? 0) / estimate.quota < 0.8)
      .catch(() => true);
    setTimeout(() => (storageCheck = null), 30000);
  }
  return storageCheck;
}

async function fromCache(kind) {
  const cache = await caches.open(CACHE_PREFIX + kind.folder);
  const hit = await cache.match(kind.key);
  if (hit) return hit;
  // A returning user: what ONLYOFFICE's worker cached for this folder
  if (await caches.has(OLD_CACHE_PREFIX + kind.folder)) {
    const old = await (await caches.open(OLD_CACHE_PREFIX + kind.folder)).match(kind.key, { ignoreSearch: true });
    if (old) {
      cache.put(kind.key, old.clone()).catch(() => {});
      return old;
    }
  }
  return null;
}

async function fromNetwork(request, kind) {
  // Another origin: as CORS (both CDNs allow any origin), so the response can
  // be cached (an opaque one can't, and counts ~7 MB of quota in Chrome)
  const response = kind.remote
    ? await fetch(request.url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" })
    : await fetch(request);
  if (
    kind.cacheable &&
    response.ok &&
    (response.type === "basic" || response.type === "cors") &&
    !response.redirected &&
    (await storageHealthy())
  ) {
    const copy = response.clone();
    caches.open(CACHE_PREFIX + kind.folder).then((cache) => cache.put(kind.key, copy)).catch(() => {});
  }
  return response;
}

async function handle(request, kind) {
  if (await extensionHas(kind.folder, kind.path)) {
    try {
      const response = await fromExtension(kind.folder, kind.path);
      log("extension", kind.folder, kind.path);
      stats.extension++;
      return response;
    } catch (error) {
      log("not in the extension", kind.folder, kind.path, String(error));
    }
  }
  if (kind.cacheable) {
    const cached = await fromCache(kind).catch(() => null);
    if (cached) {
      log("cache", request.url);
      stats.cache++;
      return cached;
    }
  }
  log("network", request.url);
  stats.network++;
  return fromNetwork(request, kind);
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  let kind;
  try {
    kind = classify(event.request);
  } catch {
    return;
  }
  if (!kind) return;
  event.respondWith(
    handle(event.request, kind).catch((error) => {
      log("failed, plain fetch", event.request.url, String(error));
      stats.fallback++;
      return fetch(event.request);
    }),
  );
});

/**
 * From the site:
 *   {type: "keep", folders: [...]}: delete the caches of other editor folders
 *     (versions the site no longer has), ours and ONLYOFFICE's
 *   {type: "debug", on: boolean}
 */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type === "debug") debug = !!data.on;
  if (data?.type === "keep" && Array.isArray(data.folders)) {
    const keep = new Set(data.folders.map(String));
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) || key.startsWith(OLD_CACHE_PREFIX))
            .filter((key) => !keep.has(key.slice(key.startsWith(CACHE_PREFIX) ? CACHE_PREFIX.length : OLD_CACHE_PREFIX.length)))
            .map((key) => (log("delete cache", key), caches.delete(key))),
        ),
      ),
    );
  }
});
