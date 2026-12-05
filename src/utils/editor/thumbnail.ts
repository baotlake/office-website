/**
 * Draft thumbnails: a small picture of the document's first page (slide; for
 * spreadsheets, the top-left of the visible sheet), shown in the drafts list.
 * Research and measurements: docs/draft-thumbnails.md.
 *
 * Taking one must never get in the way of editing:
 * - Only after the user has stopped (no key, pointer or wheel input in the
 *   editor for QUIET ms) and then when the browser is idle; at most once
 *   every MIN_INTERVAL ms while the page is visible.
 * - Right away when the page is hidden or the editor is left, if there were
 *   edits since the last one (the user is not looking at the editor then).
 * - The work on the main thread is one synchronous draw of a single page
 *   (measured 2–20 ms); encoding (toBlob) happens off the main thread.
 *   A draw that took long makes the next one wait longer.
 */
import type { DocumentType } from "./types";

/** Stored width in pixels: about twice the drafts card width */
const WIDTH = 360;
/** Spreadsheets: aspect of the stored picture (the drafts card is 16:10) */
const SHEET_ASPECT = 10 / 16;
/** Spreadsheets: CSS pixels of the sheet shown across the picture */
const SHEET_SPAN = 720;
const QUIET = 4000;
const MIN_INTERVAL = 30_000;

type PreviewApi = {
  asc_initPrintPreview?: (containerId: string) => void;
  asc_drawPrintPreview?: (index: number) => void;
  asc_closePrintPreview?: () => void;
};

type EditorWindow = Window & { Asc?: { editor?: PreviewApi } };

/**
 * Draws the picture into a canvas of our own (synchronous: the editor's
 * canvases are read now). Null when the document type has no method or the
 * editor's canvas can't be read (tainted by a cross-origin image).
 */
export function drawThumbnail(win: Window, documentType: DocumentType | string) {
  try {
    if (documentType === "word" || documentType === "slide") return drawPage(win);
    if (documentType === "cell") return drawSheet(win);
  } catch (error) {
    console.warn("[thumbnail] could not draw", error);
  }
  return null;
}

/** Documents and presentations: the print preview draws one page. */
function drawPage(win: Window) {
  const api = (win as EditorWindow).Asc?.editor;
  if (!api?.asc_initPrintPreview || !api.asc_drawPrintPreview || !api.asc_closePrintPreview) return null;
  const doc = win.document;
  const dpr = win.devicePixelRatio || 1;
  // The canvas is the box size × devicePixelRatio; the page is fit inside
  // with a transparent margin, so a portrait box fits both page shapes.
  const width = Math.ceil((WIDTH + 40) / dpr);
  const box = doc.createElement("div");
  box.id = `draft-thumbnail-${Math.random().toString(36).slice(2)}`;
  box.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${Math.ceil(width * 1.42)}px;pointer-events:none`;
  doc.body.appendChild(box);
  try {
    api.asc_initPrintPreview(box.id);
    api.asc_drawPrintPreview(0);
    const canvas = box.querySelector("canvas");
    if (!canvas) return null;
    const page = opaqueBounds(canvas);
    if (!page) return null;
    const out = document.createElement("canvas");
    out.width = WIDTH;
    out.height = Math.max(1, Math.round((page.height * WIDTH) / page.width));
    const ctx = out.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, page.x, page.y, page.width, page.height, 0, 0, out.width, out.height);
    return out;
  } finally {
    api.asc_closePrintPreview();
    box.remove();
  }
}

/**
 * The page's rectangle in the preview canvas: the opaque part, read along
 * the middle row and column (the margin around it is transparent).
 */
function opaqueBounds(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const { width, height } = canvas;
  const row = ctx.getImageData(0, height >> 1, width, 1).data;
  const column = ctx.getImageData(width >> 1, 0, 1, height).data;
  const span = (data: Uint8ClampedArray, length: number) => {
    let first = -1;
    let last = -1;
    for (let i = 0; i < length; i++) {
      if (data[i * 4 + 3] === 255) {
        if (first < 0) first = i;
        last = i;
      }
    }
    return first < 0 ? null : [first, last + 1];
  };
  const x = span(row, width);
  const y = span(column, height);
  if (!x || !y) return null;
  return { x: x[0], y: y[0], width: x[1] - x[0], height: y[1] - y[0] };
}

/**
 * Spreadsheets: the print preview needs the print panel's state, so the
 * sheet's own canvases are composed (cells, then charts and images; the
 * selection overlays are left out).
 */
function drawSheet(win: Window) {
  const doc = win.document;
  const layers = ["ws-canvas", "ws-canvas-graphic"]
    .map((id) => doc.getElementById(id))
    .filter((el): el is HTMLCanvasElement => el?.tagName === "CANVAS");
  const [base] = layers;
  if (!base?.width || !base.height) return null;
  const dpr = win.devicePixelRatio || 1;
  const sw = Math.min(base.width, base.height / SHEET_ASPECT, SHEET_SPAN * dpr);
  const out = document.createElement("canvas");
  out.width = WIDTH;
  out.height = Math.round(WIDTH * SHEET_ASPECT);
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = "high";
  for (const layer of layers) {
    ctx.drawImage(layer, 0, 0, sw, sw * SHEET_ASPECT, 0, 0, out.width, out.height);
  }
  return out;
}

export function encodeThumbnail(canvas: HTMLCanvasElement) {
  return new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/webp", 0.8);
    } catch {
      resolve(null);
    }
  });
}

/** An editor UI that uses the print preview itself (File menu → Print). */
function previewInUse(win: Window) {
  const panel = win.document.getElementById("file-menu-panel");
  return Boolean(panel && panel.offsetParent !== null);
}

export interface ThumbnailTracker {
  /** The document changed: take a new picture when the user stops */
  markEdited(): void;
}

/**
 * Keeps the draft's picture up to date while this editor is open (until
 * `signal` aborts). `getDraftId` names the stored draft (null: not stored
 * yet); `save` stores the picture.
 */
export function trackThumbnail({
  win,
  documentType,
  signal,
  getDraftId,
  hasThumbnail,
  save,
  draw = drawThumbnail,
  encode = encodeThumbnail,
}: {
  win: Window;
  documentType: DocumentType | string;
  signal: AbortSignal;
  getDraftId: () => string | null;
  hasThumbnail: (id: string) => Promise<boolean>;
  save: (id: string, thumbnail: Blob) => Promise<unknown>;
  /** For tests */
  draw?: typeof drawThumbnail;
  encode?: typeof encodeThumbnail;
}): ThumbnailTracker {
  const inactive = { markEdited() {} };
  if (documentType !== "word" && documentType !== "slide" && documentType !== "cell") return inactive;

  let dirty = false;
  let lastInput = 0;
  let lastCapture = 0;
  /** Main-thread time of the last draw: a slow one spaces the next out */
  let cost = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let idle: number | null = null;

  const onInput = () => {
    lastInput = Date.now();
  };
  const inputs = ["keydown", "pointerdown", "wheel", "compositionupdate"] as const;
  for (const type of inputs) {
    win.document.addEventListener(type, onInput, { capture: true, passive: true });
  }

  const capture = () => {
    const id = getDraftId();
    if (!id) return;
    if (previewInUse(win)) {
      // Still changed: try again once the panel is closed
      schedule(QUIET);
      return;
    }
    const start = performance.now();
    const canvas = draw(win, documentType);
    cost = performance.now() - start;
    lastCapture = Date.now();
    dirty = false;
    if (!canvas) return;
    void encode(canvas)
      .then((blob) => blob && save(id, blob))
      .catch((error) => console.warn("[thumbnail] could not store", error));
  };

  const interval = () => Math.max(MIN_INTERVAL, cost * 1000);

  const cancel = () => {
    if (timer !== null) clearTimeout(timer);
    if (idle !== null) cancelIdle(idle);
    timer = idle = null;
  };

  const schedule = (delay: number) => {
    if (timer !== null || idle !== null || signal.aborted) return;
    timer = setTimeout(tick, delay);
  };

  const tick = () => {
    timer = null;
    if (!dirty || signal.aborted || document.visibilityState !== "visible") return;
    const now = Date.now();
    const wait = Math.max(lastInput + QUIET - now, lastCapture + interval() - now);
    if (wait > 0) {
      schedule(wait);
      return;
    }
    idle = requestIdle(() => {
      idle = null;
      if (!dirty || signal.aborted) return;
      // Typing started again while waiting for idle time
      if (Date.now() - lastInput < QUIET) {
        schedule(QUIET);
        return;
      }
      capture();
    });
  };

  // Not looking at the editor: take it now, if it changed
  const onHidden = () => {
    if (document.visibilityState === "hidden" && dirty) {
      cancel();
      capture();
    }
  };
  document.addEventListener("visibilitychange", onHidden);

  signal.addEventListener(
    "abort",
    () => {
      cancel();
      document.removeEventListener("visibilitychange", onHidden);
      for (const type of inputs) win.document.removeEventListener(type, onInput, { capture: true });
      // Leaving the editor (it is destroyed after this): the drafts list
      // shown next should have the latest picture. Skipped if drawing was slow.
      if (dirty && cost < 50) capture();
    },
    { once: true },
  );

  // A stored draft without a picture (e.g. a copy, or a failed capture)
  const id = getDraftId();
  if (id) {
    void hasThumbnail(id).then(
      (has) => {
        if (has || signal.aborted) return;
        dirty = true;
        schedule(QUIET);
      },
      () => {},
    );
  }

  return {
    markEdited() {
      dirty = true;
      schedule(QUIET);
    },
  };
}

function requestIdle(callback: () => void): number {
  if (typeof requestIdleCallback === "function") return requestIdleCallback(callback, { timeout: 5000 });
  return window.setTimeout(callback, 0);
}

function cancelIdle(handle: number) {
  if (typeof cancelIdleCallback === "function") cancelIdleCallback(handle);
  else clearTimeout(handle);
}
