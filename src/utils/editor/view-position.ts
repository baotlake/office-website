/**
 * Where the user is in a document, so a reopened draft (reload, back/forward,
 * a rebuilt editor) shows the same place. Reading and restoring use public
 * editor APIs only and make no edit: nothing is sent as a change, the
 * document is not marked modified and nothing enters the undo history
 * (checked with the editor v9.3).
 *
 * - Text documents: the index of the cursor's paragraph in the document
 *   (GetAllParagraphs order). Restoring puts the cursor at the start of that
 *   paragraph and the view follows. ~10 ms each way at 3000 paragraphs.
 *   Character offsets (GetStartPos / MoveCursorToPos, Word's Range.Start)
 *   can't be used with the editor v9.3: GetStartPos() adds one for every
 *   text run boundary, and runs are split differently once the editor saves
 *   the document again (a checkpoint), so the same number points 16
 *   paragraphs away in a 106-page document; MoveCursorToPos() only lands on
 *   run boundaries. Paragraphs keep their number and order.
 *   KNOWN LIMITS: the offset inside the paragraph is not kept (a range
 *   inside a paragraph, GetRange(n, n).Select(), puts the cursor at its
 *   start); a cursor outside the body (text box, header) is not recorded;
 *   inside a table, the cursor's paragraph does not read reliably: it can
 *   read as the table's first paragraph (seen for cursors placed by the API
 *   and, after that, for clicks too; not understood yet), so a position in
 *   a table may come back at the table's start. After a restore the page
 *   keeps the saved position until the user moves, so a restored position
 *   that reads back differently is not written over.
 * - Spreadsheets: the active sheet and selection. The Builder API's
 *   SetActive()/Select() change the model but not the view, so the editor's
 *   own asc_showWorksheet()/asc_findCell() are used.
 * - Presentations and PDF: the current slide or page.
 *
 * The exact scroll offset is not available: the view follows the cursor,
 * selection or page.
 */
export type ViewPosition =
  | { kind: "word"; paragraph: number }
  | { kind: "cell"; sheet: number; range: string }
  | { kind: "page"; page: number };

/** Runs Office JS API code in the editor (EditorBridge.callCommand). */
export interface CommandRunner {
  callCommand<T = unknown>(code: string, options?: { recalculate?: boolean; scope?: unknown }): Promise<T>;
}

interface EditorApi {
  asc_getActiveWorksheetIndex?(): number;
  asc_getActiveRangeStr?(type: number): string;
  asc_getWorksheetsCount?(): number;
  asc_showWorksheet?(index: number): void;
  asc_findCell?(reference: string): void;
  getCurrentPage?(): number;
  getCountPages?(): number;
  goToPage?(page: number): void;
}

function editorApi(win: Window): EditorApi | null {
  return (win as Window & { Asc?: { editor?: EditorApi } }).Asc?.editor ?? null;
}

const isIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
// A cell or range reference as the editor reports it: $A$1 or $H$60:$J$64
const RANGE = /^\$?[A-Z]{1,3}\$?\d{1,7}(:\$?[A-Z]{1,3}\$?\d{1,7})?$/;

export function isViewPosition(value: unknown): value is ViewPosition {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  switch (v.kind) {
    case "word":
      return isIndex(v.paragraph);
    case "cell":
      return isIndex(v.sheet) && typeof v.range === "string" && RANGE.test(v.range);
    case "page":
      return isIndex(v.page);
    default:
      return false;
  }
}

// The cursor's paragraph by its internal id (only valid while the editor
// is open) in the document's paragraphs; -1 outside the body.
const READ_PARAGRAPH =
  "var doc = Api.GetDocument(); var range = doc.GetRangeBySelect(); if (!range) return null;" +
  " var para = range.GetAllParagraphs()[0]; if (!para) return null; var id = para.GetInternalId();" +
  " var all = doc.GetAllParagraphs();" +
  " for (var i = 0; i < all.length; i++) if (all[i].GetInternalId() === id) return i;" +
  " return null;";

const GO_TO_PARAGRAPH =
  "var para = Api.GetDocument().GetAllParagraphs()[scope.paragraph]; if (!para) return false;" +
  " var start = para.GetRange(0, 0); if (!start) return false; start.Select(); return true;";

/** Reads the position; null when it can't be told (e.g. a header is being edited). */
export async function readViewPosition(
  win: Window,
  bridge: CommandRunner,
  documentType: string,
): Promise<ViewPosition | null> {
  const api = editorApi(win);
  try {
    if (documentType === "word") {
      const paragraph = await bridge.callCommand<number | null>(READ_PARAGRAPH, { recalculate: false });
      return isIndex(paragraph) ? { kind: "word", paragraph } : null;
    }
    if (documentType === "cell") {
      const sheet = api?.asc_getActiveWorksheetIndex?.();
      const range = api?.asc_getActiveRangeStr?.(0);
      const position = { kind: "cell" as const, sheet, range };
      return isViewPosition(position) ? position : null;
    }
    if (documentType === "slide" || documentType === "pdf") {
      const page = api?.getCurrentPage?.();
      return isIndex(page) ? { kind: "page", page } : null;
    }
  } catch (error) {
    console.warn("[view] could not read the position", error);
  }
  return null;
}

/** Moves the view back to `position`; false when it no longer exists or can't be applied. */
export async function restoreViewPosition(
  win: Window,
  bridge: CommandRunner,
  position: ViewPosition,
): Promise<boolean> {
  const api = editorApi(win);
  try {
    switch (position.kind) {
      case "word":
        return Boolean(await bridge.callCommand<boolean>(GO_TO_PARAGRAPH, {
          recalculate: false,
          scope: { paragraph: position.paragraph },
        }));
      case "cell": {
        if (!api?.asc_showWorksheet || !api.asc_findCell) return false;
        const count = api.asc_getWorksheetsCount?.();
        if (count !== undefined && position.sheet >= count) return false;
        if (api.asc_getActiveWorksheetIndex?.() !== position.sheet) api.asc_showWorksheet(position.sheet);
        api.asc_findCell(position.range);
        return true;
      }
      case "page": {
        if (!api?.goToPage) return false;
        const count = api.getCountPages?.();
        if (count !== undefined && position.page >= count) return false;
        api.goToPage(position.page);
        return true;
      }
    }
  } catch (error) {
    console.warn("[view] could not restore the position", error);
  }
  return false;
}
