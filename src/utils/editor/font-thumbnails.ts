/**
 * Rows of the editor's font list sprite (fonts_thumbnail*.png.bin) for fonts
 * we add, and their cache.
 *
 * Sprite format (web-apps ComboBoxFonts.js, CThumbnailLoader.openBinary):
 * int32 BE width, int32 BE row height, int32 BE row count, then all rows top
 * to bottom as an alpha mask: a non-zero byte is one pixel with that alpha,
 * `0, n` is n transparent pixels. Row i is the font at __fonts_infos[i].
 * Rows have no separator, so each must decode to exactly width × height
 * pixels. Row sizes: 300×28 at ratio 1, up to 600×56 at 2 (×1.25 steps).
 *
 * Drawing a row takes a few ms (≈2.4 s for 530 families), so rows are cached
 * in IndexedDB, one record per font and row size (font-store.ts).
 */
import { readThumbnailRows, writeThumbnailRows, type ThumbnailRow } from "./font-store";

/** Bump when the drawing changes (size, position, colour) to redraw cached rows. */
export const RENDER_VERSION = 1;

/** Sprite variants of the font list (web-apps picks the closest ratio). */
const RATIOS = [1, 1.25, 1.5, 1.75, 2];
const ROW_WIDTH = 300;
const ROW_HEIGHT = 28;
/** Rows drawn between two yields to the event loop (the editor shares the thread). */
const BATCH = 16;

export type ThumbnailItem = {
  /** Cache key, e.g. "local:<postscriptName>". */
  key: string;
  /** Text drawn in the row (the localized name in the East Asian sprite). */
  label: string;
  /** CSS font source: local("…") list, or a loader of the font bytes. */
  source: string | (() => Promise<ArrayBuffer>);
};

export function rowSizeForRatio(pixelRatio: number) {
  let best = RATIOS[0]!;
  for (const ratio of RATIOS) if (Math.abs(pixelRatio - ratio) < Math.abs(pixelRatio - best) - 0.0001) best = ratio;
  return { width: ROW_WIDTH * best, height: ROW_HEIGHT * best };
}

// --- encoding ---------------------------------------------------------------

/** RLE-encodes the alpha channel of RGBA pixels. */
export function encodeRow(pixels: Uint8ClampedArray | Uint8Array): Uint8Array {
  const out: number[] = [];
  let run = 0;
  const flush = () => {
    while (run > 0) {
      const n = Math.min(255, run);
      out.push(0, n);
      run -= n;
    }
  };
  for (let i = 3; i < pixels.length; i += 4) {
    const alpha = pixels[i]!;
    if (alpha === 0) {
      run++;
    } else {
      flush();
      out.push(alpha);
    }
  }
  flush();
  return Uint8Array.from(out);
}

/** Number of pixels an encoded row decodes to, or -1 if it is malformed. */
export function countRowPixels(row: Uint8Array) {
  let pixels = 0;
  for (let i = 0; i < row.length; i++) {
    if (row[i] !== 0) {
      pixels++;
    } else {
      if (i + 1 >= row.length || row[i + 1] === 0) return -1;
      pixels += row[++i]!;
    }
  }
  return pixels;
}

function transparentRow(pixels: number) {
  return encodeRow(new Uint8Array(pixels * 4));
}

// --- cached rows ------------------------------------------------------------

/** Identity of a row: the font and the name drawn in it. */
export function rowId(fontKey: string, label: string) {
  return `${fontKey}\u0000${label}`;
}

/**
 * The rows of a sprite, each encoded on its own. The sprite's runs of
 * transparent pixels usually continue into the next row; they are cut at the
 * row boundary.
 */
export function splitRows(sprite: Uint8Array): Uint8Array[] {
  const view = new DataView(sprite.buffer, sprite.byteOffset, sprite.byteLength);
  const pixelsPerRow = view.getInt32(0) * view.getInt32(4);
  const count = view.getInt32(8);
  const rows: Uint8Array[] = [];
  let row: number[] = [];
  let pixels = 0;
  const endRow = () => {
    if (pixels < pixelsPerRow) return;
    rows.push(Uint8Array.from(row));
    row = [];
    pixels = 0;
  };
  for (let i = 12; i < sprite.length && rows.length < count; i++) {
    if (sprite[i] !== 0) {
      row.push(sprite[i]!);
      pixels++;
      endRow();
      continue;
    }
    let run = sprite[++i] ?? 0;
    while (run > 0 && rows.length < count) {
      const take = Math.min(run, pixelsPerRow - pixels);
      row.push(0, take);
      pixels += take;
      run -= take;
      endRow();
    }
  }
  if (rows.length !== count) throw new Error(`Font list sprite has ${rows.length} of ${count} rows`);
  return rows;
}

/**
 * A sprite whose row i is `layout[i]`: a row of `original` when ≥ 0, else
 * `added[-layout[i] - 1]`. Rows missing from either stay transparent, so the
 * rows always line up with the merged font list.
 */
export function arrangeRows(original: Uint8Array, layout: number[], added: (Uint8Array | undefined)[]) {
  const view = new DataView(original.buffer, original.byteOffset, original.byteLength);
  const width = view.getInt32(0);
  const height = view.getInt32(4);
  const own = splitRows(original);
  let blank: Uint8Array | undefined;
  const rows = layout.map((i) => (i < 0 ? added[-i - 1] : own[i]) ?? (blank ??= transparentRow(width * height)));
  const out = new Uint8Array(12 + rows.reduce((n, r) => n + r.length, 0));
  out.set(original.subarray(0, 12));
  new DataView(out.buffer).setInt32(8, rows.length);
  let offset = 12;
  for (const row of rows) {
    out.set(row, offset);
    offset += row.length;
  }
  return out;
}

// --- drawing ----------------------------------------------------------------

let faceCounter = 0;

type DrawnRow = ThumbnailRow & {
  /** False when the font couldn't be loaded and the row shows a substitute font. */
  loaded: boolean;
};

/** Draws the rows of `items`, handing them over batch by batch. */
async function drawRows(
  items: ThumbnailItem[],
  width: number,
  height: number,
  onBatch: (rows: DrawnRow[]) => Promise<void>,
) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  for (let start = 0; start < items.length; start += BATCH) {
    const batch = items.slice(start, start + BATCH);
    const rows: DrawnRow[] = [];
    const families = await Promise.all(
      batch.map(async (item) => {
        const family = `office-thumb-${++faceCounter}`;
        try {
          const source = typeof item.source === "function" ? await item.source() : item.source;
          const face = new FontFace(family, source);
          await face.load();
          document.fonts.add(face);
          return { family, face };
        } catch {
          return { family, face: null }; // drawn with the fallback font
        }
      }),
    );
    batch.forEach((item, i) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#000";
      ctx.textBaseline = "middle";
      // Matches the catalog rows: ~0.7 row-height left padding, ~half-height text
      ctx.font = `${Math.round(height * 0.5)}px "${families[i]!.family}", sans-serif`;
      ctx.fillText(item.label, Math.round(height * 0.7), height / 2, width - height * 1.4);
      rows.push({
        fontKey: item.key,
        label: item.label,
        row: encodeRow(ctx.getImageData(0, 0, width, height).data),
        loaded: !!families[i]!.face,
      });
    });
    for (const { face } of families) if (face) document.fonts.delete(face);
    await onBatch(rows);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

// --- rows with cache ---------------------------------------------------------

const locks = new Map<string, Promise<unknown>>();

/** Runs `task` after the previous task for `key` (draws each row size once at a time). */
function withLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  locks.set(key, next.catch(() => undefined));
  return next;
}

/**
 * Encoded rows for `items` at the given row size, drawn only when not cached.
 * `keep` lists the row ids (rowId) still in use, for every font and name the
 * font list may show; other cached rows are deleted.
 */
export function getThumbnailRows(
  items: ThumbnailItem[],
  width: number,
  height: number,
  keep: Set<string>,
): Promise<(Uint8Array | undefined)[]> {
  const size = `${width}x${height}@${RENDER_VERSION}`;
  const pixels = width * height;
  return withLock(size, async () => {
    const t0 = performance.now();
    const rows = new Map<string, Uint8Array>();
    const stale: IDBValidKey[] = [];
    for (const { key, record } of await readThumbnailRows(size)) {
      const id = rowId(record.fontKey, record.label);
      // Unused (font gone, name changed) or damaged rows are dropped.
      if (typeof record.label !== "string" || !keep.has(id) || countRowPixels(record.row) !== pixels) stale.push(key);
      else rows.set(id, record.row);
    }
    const missing = [
      ...new Map(
        items.filter((item) => !rows.has(rowId(item.key, item.label))).map((item) => [rowId(item.key, item.label), item]),
      ).values(),
    ];
    if (stale.length && !missing.length) await writeThumbnailRows(size, [], stale);
    let first = true;
    let substituted = 0;
    await drawRows(missing, width, height, async (batch) => {
      for (const row of batch) rows.set(rowId(row.fontKey, row.label), row.row);
      // Saved batch by batch: an interrupted run keeps what it drew. A row
      // drawn with a substitute font serves this time only, so it is drawn
      // again once the font loads.
      const loaded = batch.filter((row) => row.loaded).map(({ fontKey, label, row }) => ({ fontKey, label, row }));
      substituted += batch.length - loaded.length;
      await writeThumbnailRows(size, loaded, first ? stale : []);
      first = false;
    });
    if (substituted) console.warn(`[local-fonts] ${substituted} font list previews drawn with a substitute font (not cached)`);
    console.info(
      `[local-fonts] font list previews ${width}×${height}: ${items.length - missing.length} cached, ${missing.length} drawn (${Math.round(performance.now() - t0)} ms)`,
    );
    return items.map((item) => rows.get(rowId(item.key, item.label)));
  });
}
