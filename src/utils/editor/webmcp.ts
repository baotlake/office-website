/**
 * Exposes the open ONLYOFFICE document to in-browser agents through WebMCP
 * (https://webmachinelearning.github.io/webmcp/).
 *
 * Tools are registered per editor type (text document / spreadsheet /
 * presentation) so agents only see what works for the open file. Everything
 * goes through EditorBridge (the editor API's own callCommand / callMethod),
 * so changes are regular, undoable editor actions.
 */
import { marked } from "marked";
import { EditorBridge } from "./bridge";
import {
  captureVideoFrame,
  EMU_PER_PX,
  fitSize,
  makePoster,
  parseVideo,
  resolveImage,
  type ResolvedImage,
  type VideoInfo,
} from "./media";
import { VIDEO_PLAYER_GUID } from "./plugins";
import { DocumentType } from "./types";
import {
  getModelContext,
  registerTools,
  toolError,
  toolText,
  type JsonSchema,
  type ModelContextTool,
  type ToolInput,
  type ToolResult,
} from "@/utils/webmcp-context";

type Input = ToolInput;

export { getModelContext };

// ---------------------------------------------------------------------------
// Result helpers

class ToolInputError extends Error {}

const text = toolText;
const fail = toolError;

const wrap =
  (fn: (input: Input) => Promise<unknown>) =>
  async (input: Input): Promise<ToolResult> => {
    try {
      return text(await fn(input ?? {}));
    } catch (error) {
      return fail(error);
    }
  };

function str(input: Input, key: string, required = false): string | undefined {
  const v = input[key];
  if (v === undefined || v === null || v === "") {
    if (required) throw new ToolInputError(`\`${key}\` is required`);
    return undefined;
  }
  if (typeof v !== "string") throw new ToolInputError(`\`${key}\` must be a string`);
  return v;
}

function num(input: Input, key: string): number | undefined {
  const v = input[key];
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ToolInputError(`\`${key}\` must be a number`);
  return n;
}

const MAX_TEXT = 20_000;

function truncate(value: string, offset = 0, max = MAX_TEXT) {
  const slice = value.slice(offset, offset + max);
  return {
    text: slice,
    totalChars: value.length,
    offset,
    ...(offset + slice.length < value.length ? { truncated: true, nextOffset: offset + slice.length } : {}),
  };
}

// ---------------------------------------------------------------------------
// Office JS snippets (run inside the editor; ES5, `scope` holds the input)

const API_HINTS: Record<string, string> = {
  [DocumentType.Word]:
    "Text document API: Api.GetDocument(), Api.CreateParagraph(), Api.CreateTable(cols, rows), Api.CreateImage(src, wEmu, hEmu), " +
    "Api.CreateHyperlink(url, text), doc.GetElement(i), doc.Push(el), doc.InsertContent([els]) (at cursor), doc.MoveCursorToStart/End(), " +
    "doc.Search(text, matchCase)[0].AddComment(text, author) (review comments), doc.GetRangeBySelect(), paragraph.AddText(), paragraph.SetStyle(doc.GetStyle('Heading 1')), " +
    "doc.ToMarkdown(). Reference: https://api.onlyoffice.com/docs/office-api/usage-api/text-document-api/",
  [DocumentType.Cell]:
    "Spreadsheet API: Api.GetActiveSheet(), Api.GetSheet(name), Api.AddSheet(name), sheet.GetRange('A1:C3'), sheet.GetRangeByNumber(row0, col0), " +
    "range.SetValue(v | 2D array | '=FORMULA'), range.GetValue(), range.SetBold(true), range.SetFillColor(Api.CreateColorFromRGB(r,g,b)), " +
    "range.SetNumberFormat('0.00'), range.AddComment(text, author), sheet.AddChart('A1:B5', true, 'bar', 2, wEmu, hEmu, col0, 0, row0, 0). " +
    "Formula results are computed after the script returns. Reference: https://api.onlyoffice.com/docs/office-api/usage-api/spreadsheet-api/",
  [DocumentType.Slide]:
    "Presentation API: Api.GetPresentation(), pres.GetSlideByIndex(i), pres.GetCurrentSlide(), Api.CreateSlide(), pres.AddSlide(slide, index), " +
    "pres.GetMaster(0).GetLayoutByType('title'|'obj'|'blank'|...), slide.ApplyLayout(l), Api.CreateShape('rect', wEmu, hEmu, fill, stroke), " +
    "Api.CreateSolidFill(Api.CreateRGBColor(r,g,b)), shape.GetDocContent(), shape.SetPosition(xEmu, yEmu), slide.AddObject(obj). " +
    "Slide size: pres.GetWidth()/GetHeight() in EMU (914400 per inch, 9525 per px). Reference: https://api.onlyoffice.com/docs/office-api/usage-api/presentation-api/",
  [DocumentType.Pdf]:
    "PDF/form API: Api.GetDocument(), doc.GetPage(i). Reference: https://api.onlyoffice.com/docs/office-api/usage-api/form-api/",
};

const INFO_SCRIPTS: Record<string, string> = {
  [DocumentType.Word]: `
    var d = Api.GetDocument();
    var st = d.GetStatistics ? d.GetStatistics() : {};
    return { pages: st.PageCount, words: st.WordsCount, paragraphs: st.ParagraphCount, characters: st.SymbolsWSCount,
             blocks: d.GetElementsCount(), images: d.GetAllImages().length, videos: d.GetAllOleObjects().length,
             comments: (d.GetAllComments ? d.GetAllComments().length : undefined) };`,
  [DocumentType.Cell]: `
    var sheets = Api.GetSheets().map(function (s) {
      return { name: s.GetName(), usedRange: s.GetUsedRange().GetAddress(false, false, "xlA1", false) };
    });
    return { sheets: sheets, activeSheet: Api.GetActiveSheet().GetName() };`,
  [DocumentType.Slide]: `
    var pres = Api.GetPresentation();
    return { slides: pres.GetSlidesCount(), currentSlide: pres.GetCurSlideIndex(),
             slideSizePx: { width: Math.round(pres.GetWidth() / 9525), height: Math.round(pres.GetHeight() / 9525) },
             layouts: ["title", "obj", "secHead", "twoObj", "twoTxTwoObj", "titleOnly", "blank", "objTx", "picTx"] };`,
};

/** Paragraph text without the trailing paragraph mark. */
const PARA_TEXT_FN = `function __t(p) { try { return p.GetText().replace(/\\r?\\n$/, ""); } catch (e) { return ""; } }`;

const READ_SCRIPTS: Record<string, string> = {
  [DocumentType.Word]: `
    ${PARA_TEXT_FN}
    var d = Api.GetDocument();
    if (scope.format !== "json") return { format: "markdown", markdown: d.ToMarkdown() };
    var total = d.GetElementsCount();
    var start = Math.max(0, scope.start || 0);
    var end = Math.min(total, start + (scope.count || 200));
    var items = [];
    for (var i = start; i < end; i++) {
      var el = d.GetElement(i);
      var type = el.GetClassType ? el.GetClassType() : "unknown";
      var item = { index: i, type: type, text: __t(el) };
      if (type === "paragraph") {
        try { var st = el.GetStyle(); if (st) item.style = st.GetName(); } catch (e) {}
        try { if (el.GetAllDrawingObjects().length) item.drawings = el.GetAllDrawingObjects().length; } catch (e) {}
      } else if (type === "table") {
        try { item.rows = el.GetRowsCount(); } catch (e) {}
      }
      items.push(item);
    }
    return { format: "json", totalBlocks: total, start: start, blocks: items };`,
  [DocumentType.Cell]: `
    var sheets = Api.GetSheets().map(function (s) { return s.GetName(); });
    var sheet = scope.sheet ? Api.GetSheet(scope.sheet) : Api.GetActiveSheet();
    if (!sheet) throw new Error("Sheet not found: " + scope.sheet + ". Sheets: " + sheets.join(", "));
    var used = sheet.GetUsedRange();
    var range = scope.range ? sheet.GetRange(scope.range) : used;
    if (!range) throw new Error("Invalid range: " + scope.range);
    function grid(v) { return !Array.isArray(v) ? [[v]] : (Array.isArray(v[0]) ? v : [v]); }
    var values = grid(range.GetValue());
    var maxRows = scope.count || 200;
    var out = { sheets: sheets, sheet: sheet.GetName(),
                usedRange: used.GetAddress(false, false, "xlA1", false),
                range: range.GetAddress(false, false, "xlA1", false),
                truncated: values.length > maxRows, values: values.slice(0, maxRows) };
    if (scope.formulas) {
      // GetFormula() on a multi-cell range only returns the first cell.
      var r0 = range.GetRow() - 1, c0 = range.GetCol() - 1, f = [];
      for (var r = 0; r < Math.min(values.length, maxRows); r++) {
        var row = [];
        for (var c = 0; c < values[r].length; c++) {
          var fx = String(sheet.GetRangeByNumber(r0 + r, c0 + c).GetFormula() || "");
          row.push(fx.charAt(0) === "=" ? "=" + fx.slice(1).replace(/^\\s+/, "") : "");
        }
        f.push(row);
      }
      out.formulas = f;
    }
    return out;`,
  [DocumentType.Slide]: `
    ${PARA_TEXT_FN}
    var pres = Api.GetPresentation();
    var total = pres.GetSlidesCount();
    var start = Math.max(0, scope.start || 0);
    var end = Math.min(total, start + (scope.count || 50));
    var slides = [];
    for (var i = start; i < end; i++) {
      var slide = pres.GetSlideByIndex(i);
      var shapes = slide.GetAllShapes().map(function (sh) {
        var ph = sh.GetPlaceholder && sh.GetPlaceholder();
        var c = sh.GetDocContent && sh.GetDocContent();
        var lines = [];
        if (c) for (var k = 0; k < c.GetElementsCount(); k++) lines.push(__t(c.GetElement(k)));
        var o = { text: lines.join("\\n") };
        if (ph) o.placeholder = ph.GetType();
        return o;
      });
      slides.push({ index: i, shapes: shapes, images: slide.GetAllImages().length,
                    videos: slide.GetAllOleObjects().length });
    }
    return { totalSlides: total, currentSlide: pres.GetCurSlideIndex(), start: start, slides: slides };`,
};

// Inserts `scope.drawingKind` ("image" | "ole") at the requested place.
const INSERT_DRAWING_SCRIPTS: Record<string, string> = {
  [DocumentType.Word]: `
    var d = Api.GetDocument();
    var obj = scope.drawingKind === "ole"
      ? Api.CreateOleObject(scope.src, scope.w, scope.h, scope.data, scope.appId)
      : Api.CreateImage(scope.src, scope.w, scope.h);
    var p = Api.CreateParagraph();
    p.AddDrawing(obj);
    if (scope.align) p.SetJc(scope.align);
    var items = [p];
    if (scope.caption || scope.link) {
      var c = Api.CreateParagraph();
      if (scope.align) c.SetJc(scope.align);
      if (scope.link) {
        c.AddText("\\u25B6 ");
        c.AddElement(Api.CreateHyperlink(scope.link, scope.caption || scope.link, scope.link));
      } else {
        c.AddText(scope.caption);
      }
      items.push(c);
    }
    d.InsertContent(items);
    return { inserted: scope.drawingKind, widthPx: Math.round(scope.w / 9525), heightPx: Math.round(scope.h / 9525) };`,
  [DocumentType.Slide]: `
    var pres = Api.GetPresentation();
    var slide = scope.slide !== undefined ? pres.GetSlideByIndex(scope.slide) : pres.GetCurrentSlide();
    if (!slide) throw new Error("Slide not found: " + scope.slide + " (slides: " + pres.GetSlidesCount() + ")");
    var W = pres.GetWidth(), H = pres.GetHeight();
    var w = scope.w, h = scope.h;
    var k = Math.min(1, (W * (scope.explicitSize ? 1 : 0.8)) / w, (H * (scope.explicitSize ? 1 : 0.8)) / h);
    w = Math.round(w * k); h = Math.round(h * k);
    var x = scope.x !== undefined ? scope.x : Math.round((W - w) / 2);
    var y = scope.y !== undefined ? scope.y : Math.round((H - h) / 2);
    var obj = scope.drawingKind === "ole"
      ? Api.CreateOleObject(scope.src, w, h, scope.data, scope.appId)
      : Api.CreateImage(scope.src, w, h);
    obj.SetPosition(x, y);
    slide.AddObject(obj);
    return { inserted: scope.drawingKind, slide: slide.GetSlideIndex(),
             xPx: Math.round(x / 9525), yPx: Math.round(y / 9525), widthPx: Math.round(w / 9525), heightPx: Math.round(h / 9525) };`,
  [DocumentType.Cell]: `
    var sheet = scope.sheet ? Api.GetSheet(scope.sheet) : Api.GetActiveSheet();
    if (!sheet) throw new Error("Sheet not found: " + scope.sheet);
    var anchor = scope.cell ? sheet.GetRange(scope.cell) : Api.GetSelection();
    if (!anchor) throw new Error("Invalid cell: " + scope.cell);
    var col = anchor.GetCol() - 1, row = anchor.GetRow() - 1;
    if (scope.drawingKind === "ole") sheet.AddOleObject(scope.src, scope.w, scope.h, scope.data, scope.appId, col, 0, row, 0);
    else sheet.AddImage(scope.src, scope.w, scope.h, col, 0, row, 0);
    return { inserted: scope.drawingKind, sheet: sheet.GetName(),
             cell: sheet.GetRangeByNumber(row, col).GetAddress(false, false, "xlA1", false),
             widthPx: Math.round(scope.w / 9525), heightPx: Math.round(scope.h / 9525) };`,
};

const REPLACE_SCRIPTS: Record<string, string> = {
  [DocumentType.Word]: `
    var d = Api.GetDocument();
    var n = d.Search(scope.search, !!scope.matchCase).length;
    if (n) d.SearchAndReplace({ searchString: scope.search, replaceString: scope.replace, matchCase: !!scope.matchCase });
    return { replaced: n };`,
  [DocumentType.Slide]: `
    ${PARA_TEXT_FN}
    var esc = scope.search.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
    var re = new RegExp(esc, scope.matchCase ? "g" : "gi");
    var pres = Api.GetPresentation(), n = 0;
    for (var i = 0; i < pres.GetSlidesCount(); i++) {
      pres.GetSlideByIndex(i).GetAllShapes().forEach(function (sh) {
        var c = sh.GetDocContent && sh.GetDocContent();
        if (!c) return;
        for (var k = 0; k < c.GetElementsCount(); k++) {
          var p = c.GetElement(k);
          var txt = __t(p);
          var m = txt.match(re);
          if (!m) continue;
          // Rewrite the paragraph as one run, keeping the first run's formatting
          // (range.Delete() is unreliable in presentations).
          var pr = null;
          try { var r0 = p.GetElement(0); pr = r0 && r0.GetTextPr ? r0.GetTextPr() : null; } catch (e) {}
          p.RemoveAllElements();
          var run = Api.CreateRun();
          run.AddText(txt.replace(re, function () { return scope.replace; }));
          if (pr) run.SetTextPr(pr);
          p.AddElement(run);
          n += m.length;
        }
      });
    }
    return { replaced: n };`,
  [DocumentType.Cell]: `
    var n = 0, cells = 0;
    var esc = scope.search.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
    var re = new RegExp(esc, scope.matchCase ? "g" : "gi");
    var sheets = scope.sheet ? [Api.GetSheet(scope.sheet)] : Api.GetSheets();
    sheets.forEach(function (sheet) {
      if (!sheet) return;
      var used = sheet.GetUsedRange();
      var r0 = used.GetRow() - 1, c0 = used.GetCol() - 1;
      var f = used.GetFormula();
      if (!Array.isArray(f)) f = [[f]]; else if (!Array.isArray(f[0])) f = [f];
      for (var r = 0; r < f.length; r++) for (var c = 0; c < f[r].length; c++) {
        var v = String(f[r][c] == null ? "" : f[r][c]);
        if (!v || v.charAt(0) === "=") continue;
        var m = v.match(re);
        if (!m) continue;
        n += m.length; cells++;
        sheet.GetRangeByNumber(r0 + r, c0 + c).SetValue(v.replace(re, scope.replace));
      }
    });
    return { replaced: n, cells: cells };`,
};

// ---------------------------------------------------------------------------
// Tool registration

export type OfficeToolsOptions = {
  bridge: EditorBridge;
  documentType: DocumentType;
  getTitle: () => string;
  signal: AbortSignal;
};

const POSITION_SCHEMA = {
  type: "string",
  enum: ["cursor", "start", "end"],
  default: "cursor",
  description: "Text documents: where to insert. 'cursor' replaces the current selection.",
};

/** Registers the Office tools. Returns false if the browser has no WebMCP. */
export function registerOfficeTools(options: OfficeToolsOptions): boolean {
  if (!getModelContext()) return false;
  return registerTools(createOfficeTools(options), options.signal);
}

export function createOfficeTools({ bridge, documentType, getTitle, signal }: OfficeToolsOptions): ModelContextTool[] {
  const type = documentType;
  const isWord = type === DocumentType.Word;
  const isCell = type === DocumentType.Cell;
  const isSlide = type === DocumentType.Slide;
  const apiHint = API_HINTS[type] ?? API_HINTS[DocumentType.Word]!;
  const run = <T = unknown>(code: string, scope: unknown = {}, recalculate = true) =>
    bridge.callCommand<T>(code, { scope, recalculate });

  /**
   * Text documents: puts the cursor in an empty, plain paragraph at the start
   * or end, so inserted content neither merges into nor inherits the style of
   * neighbouring text.
   */
  const moveCursor = async (position?: string) => {
    if (!isWord || !position || position === "cursor") return;
    await run(
      `${PARA_TEXT_FN}
       var d = Api.GetDocument();
       function empty(el) { return el && el.GetClassType() === "paragraph" && __t(el) === "" && !el.GetAllDrawingObjects().length; }
       if (scope.p === "start") {
         if (!empty(d.GetElement(0))) d.AddElement(0, Api.CreateParagraph());
         d.MoveCursorToStart();
       } else {
         if (!empty(d.GetElement(d.GetElementsCount() - 1))) d.Push(Api.CreateParagraph());
         d.MoveCursorToEnd();
       }`,
      { p: position },
    );
  };

  /** Pixel size → EMU, fitted to a sensible box for the editor type. */
  const drawingSize = (natural: { width: number; height: number }, input: Input) => {
    const want = { width: num(input, "width"), height: num(input, "height") };
    const max = isWord ? { width: 620, height: 860 } : isCell ? { width: 960, height: 720 } : { width: 4000, height: 4000 };
    const px = fitSize(natural, want, max);
    return { w: px.width * EMU_PER_PX, h: px.height * EMU_PER_PX, explicitSize: want.width !== undefined || want.height !== undefined };
  };

  const placement = (input: Input) => {
    const slide = num(input, "slide");
    const x = num(input, "x");
    const y = num(input, "y");
    return {
      position: str(input, "position"),
      align: str(input, "align"),
      slide,
      x: x === undefined ? undefined : Math.round(x * EMU_PER_PX),
      y: y === undefined ? undefined : Math.round(y * EMU_PER_PX),
      sheet: str(input, "sheet"),
      cell: str(input, "cell"),
    };
  };

  const placementSchema: Record<string, JsonSchema> = isWord
    ? {
        position: POSITION_SCHEMA,
        align: { type: "string", enum: ["left", "center", "right"], description: "Paragraph alignment." },
      }
    : isSlide
      ? {
          slide: { type: "integer", minimum: 0, description: "0-based slide index (default: current slide)." },
          x: { type: "number", description: "Left offset in px (default: centered)." },
          y: { type: "number", description: "Top offset in px (default: centered)." },
        }
      : {
          sheet: { type: "string", description: "Sheet name (default: active sheet)." },
          cell: { type: "string", description: "Top-left anchor cell, e.g. 'D2' (default: selected cell)." },
        };

  const insertDrawing = INSERT_DRAWING_SCRIPTS[type];

  const tools: ModelContextTool[] = [
    {
      name: "office_get_document_info",
      title: "Get document info",
      description:
        "Overview of the open document: title, editor type (word = text document, cell = spreadsheet, slide = presentation), " +
        "size (pages/words, sheets, slides), what the user has selected, and an API cheat sheet for office_run_script. Call this first.",
      inputSchema: { type: "object", properties: {} },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: wrap(async () => {
        const info = INFO_SCRIPTS[type] ? await run<Record<string, unknown>>(INFO_SCRIPTS[type]!, {}, false) : {};
        const selection = isCell
          ? await run(
              `var s = Api.GetSelection(); if (!s) return null; var v = s.GetValue();
               return { sheet: Api.GetActiveSheet().GetName(), address: s.GetAddress(false, false, "xlA1", false), values: Array.isArray(v) ? (Array.isArray(v[0]) ? v.slice(0, 50) : [v]) : [[v]] };`,
              {},
              false,
            )
          : String(
              (await bridge.callMethod("GetSelectedText", [
                { Numbering: true, Math: true, TableCellSeparator: "\t", ParaSeparator: "\n", TabSymbol: "\t" },
              ])) ?? "",
            ).slice(0, 2000);
        return { title: getTitle(), editor: type, ...info, selection, apiHint };
      }),
    },
    {
      name: "office_read_document",
      title: "Read document content",
      description: isWord
        ? "Reads the text document. format 'markdown' (default) returns the whole document as Markdown (headings, lists, links, tables); " +
          "'json' returns blocks with index, type, style and text (use start/count to page). Long output is paged with offset."
        : isCell
          ? "Reads cell values of a sheet as a 2D array (used range by default, or `range`). Set formulas=true to also get formulas."
          : "Reads slides: text of every shape (with placeholder type), and image/video counts per slide. Use start/count to page.",
      inputSchema: {
        type: "object",
        properties: isWord
          ? {
              format: { type: "string", enum: ["markdown", "json"], default: "markdown" },
              offset: { type: "integer", minimum: 0, description: "Markdown: character offset to continue from." },
              start: { type: "integer", minimum: 0, description: "JSON: first block index." },
              count: { type: "integer", minimum: 1, maximum: 1000, description: "JSON: max blocks." },
            }
          : isCell
            ? {
                sheet: { type: "string", description: "Sheet name (default: active sheet)." },
                range: { type: "string", description: "A1 range, e.g. 'A1:D20' (default: used range)." },
                formulas: { type: "boolean", description: "Also return a parallel 2D array with each cell's formula ('' for constants)." },
                count: { type: "integer", minimum: 1, maximum: 5000, description: "Max rows (default 200)." },
              }
            : {
                start: { type: "integer", minimum: 0 },
                count: { type: "integer", minimum: 1, maximum: 500 },
              },
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: wrap(async (input) => {
        const script = READ_SCRIPTS[type];
        if (!script) throw new Error(`Reading is not supported for "${type}" documents`);
        const result = await run<Record<string, unknown>>(script, input, false);
        if (isWord && typeof result?.markdown === "string") {
          const { text: markdown, ...page } = truncate(result.markdown, num(input, "offset") ?? 0);
          return { format: "markdown", markdown, ...page };
        }
        return result;
      }),
    },
    {
      name: "office_insert_content",
      title: "Insert rich content",
      description:
        (isWord
          ? "Inserts content into the text document at the cursor (replacing the selection), or at the start/end. "
          : isSlide
            ? "Inserts content on the current slide (into the selected text box, or as a new text box). "
            : "Pastes content at the selected cell (HTML/Markdown tables fill cells). ") +
        "format 'markdown' (default) supports headings, **bold**, *italic*, lists, links, tables, quotes and code; 'html' accepts " +
        "<h1>-<h6>, <p>, <b>/<i>/<u>, <ul>/<ol>, <table>, <a>, <img src=data:…>; 'text' inserts plain text.",
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string", description: "Content to insert." },
          format: { type: "string", enum: ["markdown", "html", "text"], default: "markdown" },
          ...(isWord ? { position: POSITION_SCHEMA } : {}),
        },
        required: ["content"],
      },
      execute: wrap(async (input) => {
        const content = str(input, "content", true)!;
        const format = str(input, "format") ?? "markdown";
        await moveCursor(str(input, "position"));
        if (format === "text") {
          await bridge.callMethod("PasteText", [content]);
        } else {
          const html =
            format === "html" ? content : (marked.parse(content, { async: false, gfm: true, breaks: false }) as string);
          await bridge.callMethod("PasteHtml", [html]);
        }
        return { inserted: format, chars: content.length };
      }),
    },
  ];

  if (insertDrawing) {
    const insertImage = async (input: Input, source: string) => {
      const image = await resolveImage(source, signal);
      const size = drawingSize(image, input);
      await moveCursor(str(input, "position"));
      return run(insertDrawing, {
        drawingKind: "image",
        src: image.src,
        ...size,
        ...placement(input),
        caption: str(input, "caption"),
      });
    };

    const insertVideo = async (input: Input, info: VideoInfo) => {
      const title = str(input, "title");
      const posterUrl = str(input, "poster");
      let poster: ResolvedImage | null = null;
      const notes: string[] = [];
      for (const candidate of [posterUrl, ...(info.posters ?? [])]) {
        if (!candidate || poster) continue;
        try {
          const image = await resolveImage(candidate, signal);
          // YouTube serves a 120x90 placeholder when a size does not exist.
          if (candidate !== posterUrl && image.width <= 120) continue;
          poster = image;
        } catch (error) {
          if (candidate === posterUrl) notes.push(`\`poster\` unavailable: ${(error as Error).message}`);
        }
      }
      if (!poster && info.kind === "file") poster = await captureVideoFrame(info.url);
      if (!poster) {
        const src = makePoster(info, title);
        poster = { src, width: 1280, height: 720, bytes: src.length };
      }
      const size = drawingSize(poster, { width: 640, ...input });
      await moveCursor(str(input, "position"));
      const result = await run<Record<string, unknown>>(insertDrawing, {
        drawingKind: "ole",
        src: poster.src,
        data: info.url,
        appId: VIDEO_PLAYER_GUID,
        ...size,
        ...placement(input),
        ...(isWord && input.caption !== "" ? { link: info.url, caption: str(input, "caption") || title || info.url } : {}),
      });
      return {
        ...result,
        inserted: "video",
        platform: info.kind,
        playback: "Users double-click the video in the editor to play it.",
        ...(notes.length ? { notes } : {}),
      };
    };

    tools.push({
      name: "office_insert_media",
      title: "Insert image or video",
      description:
        "Inserts an image or a video from a URL. Images (http(s) or data:image/… URL) are downloaded and embedded in the file. " +
        "Videos (YouTube, Bilibili, Vimeo, or a direct .mp4/.webm/.mov/.mp3 link) become a video object with a thumbnail that " +
        "users double-click to play in the editor; other apps show the thumbnail" +
        (isWord ? ", and a '▶ title' link is added below it" : "") +
        ". The kind is detected from the URL; set `kind` to override. Size in px (aspect ratio kept when only one is given).",
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "Image or video URL (images must allow cross-origin download), or a data:image/… URL." },
          kind: { type: "string", enum: ["image", "video"], description: "Default: detected from the URL." },
          width: { type: "number", minimum: 1, description: "Width in px (images: natural size; videos: 640)." },
          height: { type: "number", minimum: 1, description: "Height in px." },
          title: { type: "string", description: "Videos: title for the thumbnail/caption." },
          poster: { type: "string", description: "Videos: thumbnail image URL or data URL." },
          ...(isWord ? { caption: { type: "string", description: "Caption below the image/video ('' for no video link)." } } : {}),
          ...placementSchema,
        },
        required: ["url"],
      },
      execute: wrap(async (input) => {
        const url = str(input, "url", true)!;
        const kind = str(input, "kind");
        if (kind === "image" || url.startsWith("data:")) return insertImage(input, url);
        const info = parseVideo(url);
        if (!info) throw new ToolInputError("`url` must be an http(s) URL or a data:image/… URL");
        const isVideo = kind === "video" || ["youtube", "bilibili", "vimeo", "file", "audio"].includes(info.kind);
        return isVideo ? insertVideo(input, info) : insertImage(input, url);
      }),
    });
  }

  tools.push({
    name: "office_search_replace",
    title: "Find and replace",
    description:
      "Replaces every occurrence of a text in the " +
      (isWord ? "document" : isSlide ? "presentation (all slides)" : "spreadsheet cell values (formulas are skipped)") +
      ". Returns how many were replaced. Use replace='' to delete.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Text to find (literal, not a regex)." },
        replace: { type: "string", description: "Replacement text." },
        matchCase: { type: "boolean", default: false },
        ...(isCell ? { sheet: { type: "string", description: "Limit to one sheet." } } : {}),
      },
      required: ["search", "replace"],
    },
    execute: wrap(async (input) => {
      const search = str(input, "search", true)!;
      const replace = typeof input.replace === "string" ? input.replace : "";
      return run(REPLACE_SCRIPTS[type] ?? REPLACE_SCRIPTS[DocumentType.Word]!, {
        search,
        replace,
        matchCase: input.matchCase === true,
        sheet: str(input, "sheet"),
      });
    }),
  });

  if (isCell) {
    tools.push({
      name: "office_set_cells",
      title: "Write cells",
      description:
        "Writes a 2D array of values into a sheet starting at `cell` (default A1). Numbers stay numbers; strings starting with " +
        "'=' are formulas (e.g. '=SUM(B2:B9)'); null or '' clears a cell. Returns the written range and the computed values. " +
        "Optionally bolds the first row as a header.",
      inputSchema: {
        type: "object",
        properties: {
          values: {
            type: "array",
            items: { type: "array", items: { type: ["string", "number", "boolean", "null"] } },
            description: "Rows of cell values.",
          },
          cell: { type: "string", default: "A1", description: "Top-left cell." },
          sheet: { type: "string", description: "Sheet name (created if it does not exist)." },
          headerRow: { type: "boolean", description: "Bold the first row." },
          autofit: { type: "boolean", default: true, description: "Auto-fit column widths." },
        },
        required: ["values"],
      },
      execute: wrap(async (input) => {
        const values = input.values;
        if (!Array.isArray(values) || !values.length || !values.every(Array.isArray)) {
          throw new ToolInputError("`values` must be a non-empty array of rows");
        }
        const width = Math.max(...values.map((row) => (row as unknown[]).length));
        const rows = (values as unknown[][]).map((row) =>
          Array.from({ length: width }, (_, i) => (row[i] === undefined || row[i] === null ? "" : row[i])),
        );
        const scope = {
          values: rows,
          cell: str(input, "cell") ?? "A1",
          sheet: str(input, "sheet"),
          headerRow: input.headerRow === true,
          autofit: input.autofit !== false,
        };
        const written = await run<{ sheet: string; address: string }>(
          `var sheet = Api.GetActiveSheet();
           if (scope.sheet) { sheet = Api.GetSheet(scope.sheet); if (!sheet) { Api.AddSheet(scope.sheet); sheet = Api.GetSheet(scope.sheet); } }
           var start = sheet.GetRange(scope.cell);
           if (!start) throw new Error("Invalid cell: " + scope.cell);
           var r0 = start.GetRow() - 1, c0 = start.GetCol() - 1;
           var rows = scope.values.length, cols = scope.values[0].length;
           var range = sheet.GetRange(sheet.GetRangeByNumber(r0, c0), sheet.GetRangeByNumber(r0 + rows - 1, c0 + cols - 1));
           range.SetValue(scope.values);
           if (scope.headerRow) sheet.GetRange(sheet.GetRangeByNumber(r0, c0), sheet.GetRangeByNumber(r0, c0 + cols - 1)).SetBold(true);
           if (scope.autofit) range.AutoFit && range.AutoFit(false, true);
           return { sheet: sheet.GetName(), address: range.GetAddress(false, false, "xlA1", false) };`,
          scope,
        );
        // Formulas are computed after the command; read the results back.
        const computed = await run(
          `var v = Api.GetSheet(scope.sheet).GetRange(scope.address).GetValue(); return Array.isArray(v) ? (Array.isArray(v[0]) ? v : [v]) : [[v]];`,
          written,
          false,
        );
        return { ...written, values: computed };
      }),
    });
  }

  if (isSlide) {
    tools.push({
      name: "office_add_slide",
      title: "Add slide",
      description:
        "Adds a slide using a layout and fills its title and body placeholders. `body` is a list of bullet lines. Inserted after " +
        "the current slide by default; the new slide becomes the current slide.",
      inputSchema: {
        type: "object",
        properties: {
          layout: {
            type: "string",
            enum: ["title", "obj", "secHead", "twoObj", "titleOnly", "blank", "objTx", "picTx"],
            default: "obj",
            description: "title = title slide, obj = title + content, secHead = section header, blank = empty.",
          },
          title: { type: "string" },
          subtitle: { type: "string", description: "For the 'title' layout." },
          body: { type: "array", items: { type: "string" }, description: "Bullet lines for the content placeholder." },
          index: { type: "integer", minimum: 0, description: "Position of the new slide (default: after the current slide)." },
        },
      },
      execute: wrap(async (input) => {
        const body = Array.isArray(input.body) ? input.body.map(String) : undefined;
        const result = await run(
          `var pres = Api.GetPresentation();
           var layout = pres.GetMaster(0).GetLayoutByType(scope.layout);
           var slide = Api.CreateSlide();
           if (layout) slide.ApplyLayout(layout);
           var index = scope.index !== undefined ? scope.index : pres.GetCurSlideIndex() + 1;
           pres.AddSlide(slide, Math.min(index, pres.GetSlidesCount()));
           function fill(shape, lines) {
             var c = shape.GetDocContent(); if (!c) return;
             c.RemoveAllElements();
             // RemoveAllElements keeps one empty paragraph (with the placeholder's formatting).
             var first = c.GetElementsCount() ? c.GetElement(0) : null;
             lines.forEach(function (line, i) {
               if (i === 0 && first) { first.AddText(line); return; }
               var p = Api.CreateParagraph(); p.AddText(line); c.Push(p);
             });
           }
           var filled = [];
           slide.GetAllShapes().forEach(function (sh) {
             var ph = sh.GetPlaceholder && sh.GetPlaceholder(); if (!ph) return;
             var t = ph.GetType();
             if ((t === "title" || t === "ctrTitle") && scope.title) { fill(sh, [scope.title]); filled.push(t); }
             else if (t === "subTitle" && (scope.subtitle || scope.body)) { fill(sh, scope.subtitle ? [scope.subtitle] : scope.body); filled.push(t); }
             else if ((t === "body" || t === "unknown" || t === "obj") && scope.body && filled.indexOf("body") < 0) { fill(sh, scope.body); filled.push("body"); }
           });
           return { slide: slide.GetSlideIndex(), slides: pres.GetSlidesCount(), layout: scope.layout, filled: filled };`,
          { layout: str(input, "layout") ?? "obj", title: str(input, "title"), subtitle: str(input, "subtitle"), body, index: num(input, "index") },
        );
        // A slide can only be selected after the command that created it.
        await run(
          `try { Api.GetPresentation().GetSlideByIndex(scope.slide).Select(); } catch (e) {}`,
          { slide: (result as { slide: number }).slide },
          false,
        ).catch(() => undefined);
        return result;
      }),
    });
  }

  tools.push(
    {
      name: "office_undo",
      title: "Undo / redo",
      description:
        "Undoes (or redoes) the last editor actions — including changes made by these tools. Redo only works directly after " +
        "undo: any new edit clears the redo history.",
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["undo", "redo"], default: "undo" },
          steps: { type: "integer", minimum: 1, maximum: 50, default: 1 },
        },
      },
      execute: wrap(async (input) =>
        bridge.history(str(input, "action") === "redo" ? "redo" : "undo", num(input, "steps") ?? 1),
      ),
    },
    {
      name: "office_run_script",
      title: "Run Office JS API script",
      description:
        "Runs ONLYOFFICE Office JS API code inside the editor for anything the other tools don't cover (comments, styles, " +
        "tables, charts, shapes, formatting…). `code` is the BODY of a function: use the global `Api`, read inputs from `scope`, " +
        "call log(...) to collect debug output, and `return` a JSON-serializable result. Synchronous ES5-style code only; no DOM. " +
        "Changes are undoable with office_undo. " +
        apiHint,
      inputSchema: {
        type: "object",
        properties: {
          code: {
            type: "string",
            description: isWord
              ? "e.g. `var t = Api.CreateTable(2, 2); Api.GetDocument().Push(t); return Api.GetDocument().GetElementsCount();`"
              : isCell
                ? "e.g. `var s = Api.GetActiveSheet(); s.GetRange('A1').SetValue(scope.x); return s.GetRange('A1').GetValue();`"
                : "e.g. `var s = Api.GetPresentation().GetCurrentSlide(); return s.GetAllShapes().length;`",
          },
          scope: { type: "object", description: "JSON data available to the code as `scope`." },
        },
        required: ["code"],
      },
      annotations: { consequentialHint: true },
      execute: wrap(async (input) => {
        const code = str(input, "code", true)!;
        const result = await run<{ result: unknown; logs: string[] }>(
          `var __logs = [];
           function log() { __logs.push([].slice.call(arguments).map(function (a) {
             try { return typeof a === "string" ? a : JSON.stringify(a); } catch (e) { return String(a); } }).join(" ")); }
           var __result = (function () {\n${code}\n})();
           return { result: __result, logs: __logs };`,
          input.scope ?? {},
        );
        return result?.logs?.length ? result : { result: result?.result };
      }),
    },
  );

  return tools;
}
