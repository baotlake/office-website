// Unit tests for the WebMCP layer (src/utils/editor/{webmcp,bridge,media}.ts).
// The editor itself is faked; the browser smoke test (window.runOfficeSmoke()
// in dev) covers the real sdkjs.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = process.cwd();
const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-webmcp-test-"));
after(() => rmSync(temporaryDir, { recursive: true, force: true }));

async function bundle(contents, filename, stubs = {}) {
  const result = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true, format: "esm", write: false, platform: "neutral",
    mainFields: ["module", "main"],
    plugins: [{
      name: "stubs",
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, ({ path: p }) =>
          p in stubs ? { path: p, namespace: "stub" } : undefined);
        builder.onLoad({ filter: /.*/, namespace: "stub" }, ({ path: p }) =>
          ({ contents: stubs[p], resolveDir: root, loader: "ts" }));
      },
    }],
  });
  const file = path.join(temporaryDir, filename);
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const media = await bundle(`export * from "./src/utils/editor/media.ts";`, "media.mjs");

// Tools bundle: images are "downloaded" by a stub (no fetch/canvas in node).
const { createOfficeTools, registerOfficeTools, EditorBridge, historyStep } = await bundle(
  `export * from "./src/utils/editor/webmcp.ts"; export * from "./src/utils/editor/bridge.ts";`,
  "webmcp.mjs",
  {
    "./media": `
      export { EMU_PER_PX, fitSize, parseVideo } from "./src/utils/editor/media.ts";
      export const resolveImage = async (src) => {
        if (src.includes("fail")) throw new Error("Could not download the image: HTTP 404");
        return { src: "data:image/png;base64,AAAA", width: 400, height: 200, bytes: 4 };
      };
      export const captureVideoFrame = async () => null;
      export const makePoster = () => "data:image/png;base64,POSTER";`,
  },
);

/** Fake EditorBridge recording calls. */
function fakeBridge(results = {}) {
  const calls = [];
  return {
    calls,
    async callCommand(code, options = {}) {
      calls.push({ kind: "command", code, scope: options.scope });
      return typeof results.command === "function" ? results.command(code, options.scope) : results.command;
    },
    async callMethod(name, args = []) {
      calls.push({ kind: "method", name, args });
      return results.method?.[name];
    },
    history(action, count) {
      calls.push({ kind: "history", action, count });
      return { steps: count };
    },
  };
}

const tools = (type, bridge = fakeBridge()) =>
  Object.fromEntries(
    createOfficeTools({ bridge, documentType: type, getTitle: () => "Doc", signal: new AbortController().signal })
      .map((t) => [t.name, t]),
  );

const parse = (result) => JSON.parse(result.content[0].text);

test("registers a small tool set per editor type", () => {
  const common = [
    "office_get_document_info", "office_read_document", "office_insert_content", "office_insert_media",
    "office_search_replace", "office_undo", "office_run_script",
  ];
  assert.deepEqual(Object.keys(tools("word")).sort(), [...common].sort());
  assert.deepEqual(Object.keys(tools("cell")).sort(), [...common, "office_set_cells"].sort());
  assert.deepEqual(Object.keys(tools("slide")).sort(), [...common, "office_add_slide"].sort());
  for (const tool of Object.values(tools("word"))) {
    assert.match(tool.name, /^[A-Za-z0-9_.-]{1,128}$/);
    assert.equal(tool.inputSchema.type, "object");
    assert.ok(tool.description.length > 20, tool.name);
  }
});

test("every generated Office script compiles (catches template-literal escaping bugs)", async () => {
  const inputs = {
    office_get_document_info: {},
    office_read_document: { format: "json", formulas: true },
    office_insert_content: { content: "# Hi", position: "end" },
    office_insert_media: { url: "https://youtu.be/abcdefghijk", position: "end" },
    office_search_replace: { search: "a.b(c)[d]$", replace: "x" },
    office_set_cells: { values: [[1, "=A1*2"]] },
    office_add_slide: { title: "T", body: ["a"] },
    office_run_script: { code: "return 1;" },
  };
  for (const type of ["word", "cell", "slide"]) {
    const bridge = fakeBridge({ command: (_code, scope) => (scope?.address ? [[1]] : { slide: 0, sheet: "S", address: "A1" }) });
    for (const [name, tool] of Object.entries(tools(type, bridge))) {
      if (!inputs[name]) continue;
      const result = await tool.execute(inputs[name]);
      assert.ok(!result.isError, `${type}/${name}: ${result.content[0].text}`);
    }
    const image = await tools(type, bridge).office_insert_media.execute({ url: "https://x/y.png", caption: "c", position: "start" });
    assert.ok(!image.isError, `${type} image: ${image.content[0].text}`);
    for (const call of bridge.calls.filter((c) => c.kind === "command")) {
      assert.doesNotThrow(() => new Function("Api", "scope", call.code), `${type}: ${call.code.slice(0, 200)}`);
    }
  }
});

test("regex literals inside Office scripts keep their escapes", async () => {
  const codeFor = async (type, name, input) => {
    const bridge = fakeBridge({ command: { replaced: 0 } });
    await tools(type, bridge)[name].execute(input);
    return bridge.calls.find((c) => c.kind === "command").code;
  };
  for (const type of ["cell", "slide"]) {
    const code = await codeFor(type, "office_search_replace", { search: "x", replace: "y" });
    // The escaping regex must survive as /[.*+?^${}()|[\]\\]/g in the generated code.
    assert.ok(code.includes("/[.*+?^${}()|[\\]\\\\]/g"), `${type} escape regex`);
  }
  const read = await codeFor("cell", "office_read_document", { formulas: true });
  assert.ok(read.includes(String.raw`/^\s+/`), "formula whitespace regex");
});

test("insert_content converts Markdown to HTML and positions the cursor first", async () => {
  const bridge = fakeBridge();
  const result = await tools("word", bridge).office_insert_content.execute({
    content: "# Title\n\n- a\n- b\n\n| x | y |\n|---|---|\n| 1 | 2 |",
    position: "end",
  });
  assert.ok(!result.isError);
  assert.equal(bridge.calls[0].kind, "command"); // cursor placement
  const paste = bridge.calls.find((c) => c.kind === "method");
  assert.equal(paste.name, "PasteHtml");
  assert.match(paste.args[0], /<h1>Title<\/h1>/);
  assert.match(paste.args[0], /<table>/);
});

test("input errors are reported to the agent without touching the editor", async () => {
  const bridge = fakeBridge();
  const t = tools("word", bridge);
  for (const [name, input] of [
    ["office_insert_content", {}],
    ["office_insert_media", { url: "not a url" }],
    ["office_run_script", { code: "" }],
    ["office_insert_media", { url: "https://fail/x.png" }],
  ]) {
    const result = await t[name].execute(input);
    assert.equal(result.isError, true, name);
    assert.match(result.content[0].text, /^Error: /);
  }
  assert.equal(bridge.calls.length, 0);
});

test("insert_media detects images vs videos from the URL", async () => {
  const image = fakeBridge({ command: { inserted: "image" } });
  await tools("slide", image).office_insert_media.execute({ url: "https://cdn.example.com/photo.jpg" });
  assert.equal(image.calls.find((c) => c.kind === "command").scope.drawingKind, "image");
  const forced = fakeBridge({ command: {} });
  await tools("slide", forced).office_insert_media.execute({ url: "https://example.com/stream", kind: "video" });
  assert.equal(forced.calls.find((c) => c.kind === "command").scope.drawingKind, "ole");
});

test("insert_media embeds videos as OLE objects for the built-in Video plugin", async () => {
  const bridge = fakeBridge({ command: { inserted: "ole" } });
  const result = parse(await tools("slide", bridge).office_insert_media.execute({ url: "https://www.bilibili.com/video/BV1xx411c7mD" }));
  assert.equal(result.platform, "bilibili");
  const { scope } = bridge.calls.find((c) => c.kind === "command");
  assert.equal(scope.drawingKind, "ole");
  assert.equal(scope.appId, "asc.{7E2C4A9B-3F51-4D8E-A6B0-9C1D2E3F4A5B}");
  assert.equal(scope.data, "https://www.bilibili.com/video/BV1xx411c7mD");
  assert.equal(scope.src, "data:image/png;base64,POSTER");
});

test("run_script returns logs only when there are any", async () => {
  const withLogs = fakeBridge({ command: { result: 3, logs: ["a 1"] } });
  assert.deepEqual(parse(await tools("word", withLogs).office_run_script.execute({ code: "log('a', 1); return 3;" })), { result: 3, logs: ["a 1"] });
  const noLogs = fakeBridge({ command: { result: 3, logs: [] } });
  assert.deepEqual(parse(await tools("word", noLogs).office_run_script.execute({ code: "return 3;" })), { result: 3 });
});

test("EditorBridge passes the callback as the 3rd callCommand argument and unwraps results", async () => {
  let received;
  const api = {
    callCommand(...args) {
      received = args;
      // Evaluate the generated wrapper like the editor does (last expression value).
      const value = (0, eval)(args[0]);
      args[2](value);
    },
    callMethod(name, params, cb) { cb(`${name}:${params.length}`); },
  };
  const bridge = new EditorBridge({ contentWindow: { Asc: { editor: api } } });
  assert.equal(await bridge.callCommand("return scope.x * 2;", { scope: { x: 21 } }), 42);
  assert.equal(received.length, 3);
  assert.equal(received[1], true);
  assert.equal(typeof received[2], "function");
  await assert.rejects(bridge.callCommand("throw new TypeError('boom');"), /TypeError: boom/);
  await assert.rejects(bridge.callCommand("throw new Error('plain');"), (e) => e.message === "plain");
  assert.equal(await bridge.callMethod("GetVersion", [1, 2]), "GetVersion:2");
});

test("EditorBridge rejects when the editor API is missing or never answers", async () => {
  assert.throws(() => new EditorBridge({ contentWindow: {} }), /Editor API not available/);
  const bridge = new EditorBridge({ contentWindow: { editor: { callCommand() {}, callMethod() {} } } });
  await assert.rejects(bridge.callCommand("return 1;", { timeout: 20 }), /did not answer within 20ms/);
});

test("undo uses Undo/Redo or the spreadsheet asc_Undo/asc_Redo and stops when nothing is left", () => {
  let undone = 0;
  const cell = { asc_Undo() { undone++; }, asc_getCanUndo: () => undone < 2, asc_getCanRedo: () => true };
  assert.deepEqual(historyStep(cell, "undo", 5), { steps: 2, canUndo: false, canRedo: true });
  assert.throws(() => historyStep({}, "redo", 1), /redo is not available/);
});

test("registerOfficeTools registers with an AbortSignal and skips browsers without WebMCP", () => {
  const options = { bridge: fakeBridge(), documentType: "word", getTitle: () => "Doc", signal: new AbortController().signal };
  globalThis.document = {};
  assert.equal(registerOfficeTools(options), false);
  const registered = [];
  globalThis.document = { modelContext: { registerTool: (tool, opts) => registered.push([tool.name, opts.signal]) } };
  assert.equal(registerOfficeTools(options), true);
  assert.equal(registered.length, 7);
  assert.ok(registered.every(([, signal]) => signal === options.signal));
  delete globalThis.document;
});

test("parseVideo recognizes platforms and media files", () => {
  const { parseVideo } = media;
  assert.equal(parseVideo("https://youtu.be/aqz-KE-bpKQ?t=30").id, "aqz-KE-bpKQ");
  assert.equal(parseVideo("https://www.youtube.com/watch?v=aqz-KE-bpKQ").kind, "youtube");
  assert.equal(parseVideo("https://m.youtube.com/shorts/aqz-KE-bpKQ").id, "aqz-KE-bpKQ");
  assert.equal(parseVideo("https://www.bilibili.com/video/BV1GJ411x7h7?p=2").id, "BV1GJ411x7h7");
  assert.equal(parseVideo("https://vimeo.com/76979871").kind, "vimeo");
  assert.equal(parseVideo("https://cdn.example.com/a/clip.MP4?sig=1").kind, "file");
  assert.equal(parseVideo("https://cdn.example.com/a/song.mp3").kind, "audio");
  assert.equal(parseVideo("https://example.com/watch").kind, "page");
  assert.equal(parseVideo("javascript:alert(1)"), null);
  assert.equal(parseVideo("not a url"), null);
});

test("fitSize keeps the aspect ratio and fits the box", () => {
  const { fitSize } = media;
  assert.deepEqual(fitSize({ width: 400, height: 200 }, {}, { width: 1000, height: 1000 }), { width: 400, height: 200 });
  assert.deepEqual(fitSize({ width: 400, height: 200 }, { width: 100 }, { width: 1000, height: 1000 }), { width: 100, height: 50 });
  assert.deepEqual(fitSize({ width: 400, height: 200 }, { height: 100 }, { width: 1000, height: 1000 }), { width: 200, height: 100 });
  assert.deepEqual(fitSize({ width: 4000, height: 2000 }, {}, { width: 620, height: 860 }), { width: 620, height: 310 });
});
