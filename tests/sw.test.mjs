// The site's service worker (public/sw.js): which requests it takes, and
// where their files come from.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("public/sw.js", "utf8");
const EXT = "chrome-extension://abc/editor/9.3.0.24-1/";
const CDN = "https://docs-eo.ziziyi.com/v9.3.0.24-1/";

/** Loads sw.js with fake fetch and caches; `files`: URL → body */
function load({ query = "", files = {}, host = "office.ziziyi.com" } = {}) {
  const listeners = {};
  const fetched = [];
  const stores = new Map();
  const cacheOf = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async (key) => store.get(String(key))?.clone() ?? undefined,
      put: async (key, response) => void store.set(String(key), response),
    };
  };
  const fetch = async (input) => {
    const requested = typeof input === "string" ? input : input.url;
    fetched.push(requested);
    // Static files: the query doesn't matter
    const url = requested in files ? requested : requested.split("?")[0];
    if (!(url in files)) {
      if (url.startsWith("chrome-extension:")) throw new TypeError("Failed to fetch");
      return new Response("missing", { status: 404 });
    }
    const response = new Response(files[url], { status: 200 });
    Object.defineProperty(response, "type", { value: url.startsWith("chrome-extension:") ? "basic" : "cors" });
    return response;
  };
  const context = {
    self: {
      location: new URL(`https://${host}/sw.js${query}`),
      addEventListener: (type, listener) => (listeners[type] = listener),
      skipWaiting() {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async (name) => cacheOf(name),
      has: async (name) => stores.has(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    },
    navigator: { storage: { estimate: async () => ({ usage: 1, quota: 100 }) } },
    fetch, Response, URL, URLSearchParams, Promise, Set, Map, JSON, console, setTimeout, Error, TypeError, String, Array, Object,
  };
  vm.runInNewContext(source, context);
  /** Runs a fetch event: the response, or null when the worker leaves it */
  const request = async (url, init = {}) => {
    let answer = null;
    listeners.fetch({
      request: new Request(url, init),
      respondWith: (promise) => (answer = promise),
    });
    if (!answer) return null;
    return (await answer).text();
  };
  return { request, fetched, stores, listeners };
}

const ext = (map) => "?ext=" + encodeURIComponent(JSON.stringify(map));

test("only editor files: CDN folders, the site's version folders and x2t", async () => {
  const sw = load({ files: { [CDN + "sdkjs/word/sdk-all.js"]: "cdn" } });
  assert.equal(await sw.request(CDN + "sdkjs/word/sdk-all.js"), "cdn");
  assert.equal(await sw.request("https://office.ziziyi.com/assets/index.js"), null, "site files");
  assert.equal(await sw.request("https://office.ziziyi.com/editor?new=docx"), null, "site pages");
  assert.equal(await sw.request("https://other.example/v9.3.0.24-1/sdkjs/word/sdk-all.js"), null, "other hosts");
  assert.equal(await sw.request("https://office-plugins.ziziyi.com/v9/sdkjs-plugins/ai/config.json"), null, "folders that change");
  assert.equal(await sw.request(CDN + "sdkjs/word/sdk-all.js", { method: "POST", body: "x" }), null, "not GET");
  assert.equal(await sw.request(CDN + "sdkjs/word/sdk-all.js", { headers: { range: "bytes=0-1" } }), null, "ranges");
  assert.ok(sw.listeners.fetch);
});

test("the extension's copy first, then the CDN for what it lacks", async () => {
  const sw = load({
    query: ext({ "v9.3.0.24-1": EXT }),
    files: {
      [EXT + "files.json"]: JSON.stringify(["sdkjs/word/sdk-all.js"]),
      [EXT + "sdkjs/word/sdk-all.js"]: "extension",
      [CDN + "sdkjs/word/sdk-all.js"]: "cdn",
      [CDN + "fonts/000"]: "font",
    },
  });
  assert.equal(await sw.request(CDN + "sdkjs/word/sdk-all.js?v=1"), "extension");
  assert.equal(await sw.request(CDN + "fonts/000"), "font");
  assert.ok(!sw.fetched.includes(EXT + "fonts/000"), "not in the file list: not tried");
});

test("without a file list, a file the extension lacks falls back to the CDN", async () => {
  const sw = load({ query: ext({ "v9.3.0.24-1": EXT }), files: { [CDN + "fonts/001"]: "font" } });
  assert.equal(await sw.request(CDN + "fonts/001"), "font");
  assert.ok(sw.fetched.includes(EXT + "fonts/001"));
});

test("CDN files are cached by path, extension files are not", async () => {
  const sw = load({
    query: ext({ "v9.3.0.24-1": EXT }),
    files: { [EXT + "files.json"]: "[]", [CDN + "sdkjs/cell/sdk-all.js"]: "cdn" },
  });
  assert.equal(await sw.request(CDN + "sdkjs/cell/sdk-all.js?a"), "cdn");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const before = sw.fetched.length;
  assert.equal(await sw.request(CDN + "sdkjs/cell/sdk-all.js?b"), "cdn");
  assert.equal(sw.fetched.length, before, "second time from the cache");
  assert.ok(sw.stores.get("editor-files:v9.3.0.24-1").has(CDN + "sdkjs/cell/sdk-all.js"));
});

test("a returning user's ONLYOFFICE cache is used", async () => {
  const sw = load();
  sw.stores.set("document_editor_static_v9.3.0.24-1", new Map([[CDN + "sdkjs/slide/sdk-all.js", new Response("old")]]));
  assert.equal(await sw.request(CDN + "sdkjs/slide/sdk-all.js"), "old");
  assert.ok(!sw.fetched.length, "no request");
});

test("the site's per-CDN page folders are cached, other site paths are not taken", async () => {
  const sw = load({ files: { "https://office.ziziyi.com/v9.3.0.24-2-eo/web-apps/apps/api/documents/api.js": "api" } });
  assert.equal(await sw.request("https://office.ziziyi.com/v9.3.0.24-2-eo/web-apps/apps/api/documents/api.js"), "api");
  assert.ok(sw.stores.has("editor-files:v9.3.0.24-2-eo"));
  assert.equal(await sw.request("https://office.ziziyi.com/v9/whatever.js"), null);
});

test("x2t on the site comes from the extension when it holds it", async () => {
  const sw = load({
    query: ext({ "x2t-3": "chrome-extension://abc/x2t-3/" }),
    files: { "chrome-extension://abc/x2t-3/x2t.wasm": "wasm" },
  });
  assert.equal(await sw.request("https://office.ziziyi.com/x2t-3/x2t.wasm"), "wasm");
});

test("only extension URLs are accepted as the extension's bases", async () => {
  const sw = load({
    query: ext({ "v9.3.0.24-1": "https://evil.example/" }),
    files: { [CDN + "sdkjs/word/sdk-all.js"]: "cdn" },
  });
  assert.equal(await sw.request(CDN + "sdkjs/word/sdk-all.js"), "cdn");
  assert.ok(!sw.fetched.some((url) => url.startsWith("https://evil.example")));
});

test("caches of folders the site no longer has are deleted", async () => {
  const sw = load();
  for (const name of ["editor-files:v9.3.0.24-1", "editor-files:v8-1", "document_editor_static_v8-1", "other"]) {
    sw.stores.set(name, new Map());
  }
  let done;
  sw.listeners.message({ data: { type: "keep", folders: ["v9.3.0.24-1"] }, waitUntil: (p) => (done = p) });
  await done;
  assert.deepEqual([...sw.stores.keys()].sort(), ["editor-files:v9.3.0.24-1", "other"]);
});
