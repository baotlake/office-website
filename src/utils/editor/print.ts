/**
 * Telling the server what an export is for.
 *
 * Printing, File → Download as and saving (Ctrl+S, the Save button) all make
 * the editor send the same export request, which can't tell them apart. The
 * editor API's methods for printing and downloading are wrapped to mark the
 * next export:
 * - asc_Print (File → Print, Ctrl+P, quick print): the server answers with
 *   the PDF's URL, which the editor prints, instead of downloading it;
 * - asc_DownloadAs / asc_DownloadOrigin (File → Download as): downloaded.
 * An unmarked export is a save: sdkjs saves through an internal function
 * (asc_Save is only an alias of it), which can't be wrapped.
 *
 * Only names sdkjs exports are touched.
 */

type Method = (...args: unknown[]) => unknown;
type EditorWindow = Window & { Asc?: { editor?: Record<string, Method | undefined> } };

function wrap(win: Window, key: symbol, names: string[], onCall: () => void): boolean {
  const w = win as EditorWindow & { [key: symbol]: boolean | undefined };
  const api = w.Asc?.editor;
  const present = names.filter((name) => typeof api?.[name] === "function");
  if (!api || !present.length) return false;
  if (w[key]) return true;
  for (const name of present) {
    const original = api[name]!;
    api[name] = function (this: unknown, ...args: unknown[]) {
      onCall();
      return original.apply(this, args);
    };
  }
  w[key] = true;
  return true;
}

export function patchPrint(win: Window, onPrint: () => void): boolean {
  return wrap(win, Symbol.for("office.printPatched"), ["asc_Print"], onPrint);
}

export function patchDownload(win: Window, onDownload: () => void): boolean {
  return wrap(win, Symbol.for("office.downloadPatched"), ["asc_DownloadAs", "asc_DownloadOrigin"], onDownload);
}
