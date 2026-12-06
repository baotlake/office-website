/**
 * Runs Office JS API code in the editor through the editor API's own
 * `callCommand` / `callMethod` — sdkjs' "internal analog for plugins"
 * (sdkjs common/apiBase.js; exported by name as `prot["callCommand"]` and
 * `prot["callMethod"]`, so the names survive minification; unchanged since
 * at least v8.3).
 *
 * These go through the same command queue as plugins (as the built-in
 * `onlyoffice_internal_guid` plugin), so edits are regular, undoable editor
 * actions. No plugin, iframe, postMessage or license flag is involved; it only
 * needs same-origin access to the editor frame.
 *
 *   callCommand(code: string | Function, isRecalculate?: boolean, callback?: (ret) => void)
 *   callMethod(name: string, params: unknown[], callback?: (ret) => void)
 */

interface EditorApi {
  callCommand(code: string, isRecalculate?: boolean, callback?: (ret: unknown) => void): void;
  callMethod(name: string, params: unknown[], callback?: (ret: unknown) => void): void;
  // Exported by name in sdkjs: Undo/Redo (text documents, presentations),
  // asc_Undo/asc_Redo (spreadsheets).
  Undo?: () => void;
  Redo?: () => void;
  asc_Undo?: () => void;
  asc_Redo?: () => void;
  asc_getCanUndo?: () => boolean;
  asc_getCanRedo?: () => boolean;
}

export class EditorBridgeError extends Error {}

const DEFAULT_TIMEOUT = 30_000;

export class EditorBridge {
  private readonly api: EditorApi;

  constructor(frame: HTMLIFrameElement) {
    const win = frame.contentWindow as
      | (Window & { Asc?: { editor?: EditorApi }; editor?: EditorApi })
      | null;
    const api = win?.Asc?.editor ?? win?.editor;
    if (typeof api?.callCommand !== "function" || typeof api.callMethod !== "function") {
      throw new EditorBridgeError("Editor API not available");
    }
    this.api = api;
  }

  /**
   * Runs Office JS API code (`Api.*`) inside the editor. `code` is a function
   * body; its `return` value (JSON-serializable) resolves the promise. `scope`
   * is available as `Asc.scope` / `scope` inside the code.
   */
  callCommand<T = unknown>(
    code: string,
    options: { scope?: unknown; recalculate?: boolean; timeout?: number } = {},
  ): Promise<T> {
    const { scope = {}, recalculate = true, timeout } = options;
    // The editor swallows exceptions thrown by commands, so catch them here and
    // report them through the return value.
    const wrapped =
      `var Asc = {}; Asc.scope = ${JSON.stringify(scope)}; var scope = Asc.scope;` +
      `(function(){ try { return { ok: true, value: (function(){\n${code}\n})() }; }` +
      ` catch (e) { return { ok: false, error: e && e.message ? (e.name && e.name !== "Error" ? e.name + ": " : "") + e.message : String(e) }; } })();`;
    return withTimeout<{ ok?: boolean; value?: T; error?: string } | undefined>(
      (done) => this.api.callCommand(wrapped, recalculate, done),
      timeout,
    ).then((r) => {
      if (r && r.ok === false) throw new EditorBridgeError(r.error);
      return r?.value as T;
    });
  }

  /** Undoes/redoes up to `count` steps (stops early when nothing is left). */
  history(action: "undo" | "redo", count = 1): HistoryResult {
    return historyStep(this.api, action, count);
  }

  /** Calls an editor (plugin) method, e.g. "GetSelectedText", "PasteHtml", "GetVersion". */
  callMethod<T = unknown>(
    name: string,
    args: unknown[] = [],
    options: { timeout?: number } = {},
  ): Promise<T> {
    return withTimeout<T>((done) => this.api.callMethod(name, args, done), options.timeout);
  }
}

export type HistoryResult = { steps: number; canUndo?: boolean; canRedo?: boolean };

export function historyStep(api: EditorApi, action: "undo" | "redo", count: number): HistoryResult {
  const fn = action === "undo" ? (api.Undo ?? api.asc_Undo) : (api.Redo ?? api.asc_Redo);
  const can = action === "undo" ? api.asc_getCanUndo : api.asc_getCanRedo;
  if (typeof fn !== "function") throw new EditorBridgeError(`${action} is not available`);
  let steps = 0;
  for (; steps < count; steps++) {
    if (typeof can === "function" && !can.call(api)) break;
    fn.call(api);
  }
  return {
    steps,
    canUndo: api.asc_getCanUndo?.call(api),
    canRedo: api.asc_getCanRedo?.call(api),
  };
}

function withTimeout<T>(
  start: (done: (value: unknown) => void) => void,
  timeout = DEFAULT_TIMEOUT,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new EditorBridgeError(`Editor did not answer within ${timeout}ms`)),
      timeout,
    );
    try {
      start((value) => {
        clearTimeout(timer);
        resolve(value as T);
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}
