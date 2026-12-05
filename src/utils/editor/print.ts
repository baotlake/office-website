/**
 * Printing support.
 *
 * To print, the editor exports the document as PDF with the same request as
 * "Download as PDF", then loads the URL the server answers with into a hidden
 * frame and calls its print(). The request can't tell the two apart, so the
 * editor API's asc_Print (used by File → Print, Ctrl+P and quick print) is
 * wrapped to tell the server that the next PDF export is for printing: the
 * server then answers with the PDF's URL instead of downloading it.
 *
 * Only a name sdkjs exports is touched: the editor API's asc_Print.
 */

type EditorWindow = Window & {
  Asc?: { editor?: { asc_Print?: (...args: unknown[]) => unknown } };
};

const PATCHED = Symbol.for("office.printPatched");

export function patchPrint(win: Window, onPrint: () => void): boolean {
  const w = win as EditorWindow & { [PATCHED]?: boolean };
  const api = w.Asc?.editor;
  if (!api?.asc_Print) return false;
  if (w[PATCHED]) return true;

  const print = api.asc_Print;
  api.asc_Print = function (this: unknown, ...args: unknown[]) {
    onPrint();
    return print.apply(this, args);
  };

  w[PATCHED] = true;
  return true;
}
