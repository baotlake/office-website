# Draft Thumbnails

Research notes for storing a small preview image with each draft, so that
the drafts list (home page, settings) can show what each document looks like
instead of only its name.

Status: implemented 2026-12-06 (`utils/editor/thumbnail.ts`, shown in the
home page's draft cards). Measurements were taken in Chrome against the dev
server with ONLYOFFICE 9.3.0.24-1. PDF has no thumbnail yet.

## As Implemented

- Stored picture: 360 px wide WebP (quality 0.8), 7–15 KB for the tested
  documents. Documents and slides keep the page's own aspect (cropped to the
  opaque page rectangle, read along the middle row and column of the preview
  canvas); spreadsheets are 16:10, about 720 CSS px of the sheet.
- `asc_drawPrintPreview` is synchronous and fast: 2–20 ms for a page (the
  first draw is the slowest); no wait is needed. Encoding (`toBlob`) is off
  the main thread. No long task (> 50 ms) was recorded during a capture.
- When (`trackThumbnail`):
  - after an edit, once there has been no key, pointer, wheel or IME input
    in the editor for 4 s, then in `requestIdleCallback`; input during the
    wait for idle time postpones it again;
  - at most once every 30 s while visible (longer if a draw was slow:
    1000 × its time);
  - right away when the page is hidden or the editor is left (SPA), if
    edited since the last one (skipped on leaving if the last draw took
    50 ms or more);
  - once after opening a stored draft that has no picture (a copy, or a
    capture that failed).
- A capture makes the editor fire `asc_onFocusObject` (toolbar state
  refresh). Checked by hand 2026-12-06: an open toolbar dropdown stays open.
- Skipped while the File menu panel is open (its Print panel would share the
  print preview object). Printing itself uses a PDF export, not the preview.
- Storage: object store `thumbnails` (draft id → Blob) in `office-drafts`,
  still version 1. A database without the store is deleted and rebuilt
  (development: the old drafts were test data), with a `blocking` handler so
  other tabs close their connection. Saving is skipped when the draft is not
  stored. Deleted with the draft; counted in its size.
- Tests: `tests/thumbnail.test.mjs` (timing, with a mocked clock).

## Goals

- One image per draft, about 240 px wide, a few KB (WebP).
- Shows the first page or slide (spreadsheets: the top-left of the sheet), not
  wherever the user happens to be scrolled.
- Never slows down typing, and never touches what the user sees in the editor.
- Failure to capture never affects the draft itself.

## Capture Methods

All of them run in the website page against the editor frame
(`iframe[name="frameEditor"]`), which is same-origin, through the editor API
`frame.contentWindow.Asc.editor`.

### Documents and presentations: print preview

The editor API has a print preview that renders one page into a container of
our choosing, independent of the main view:

```ts
const win = frame.contentWindow!;
const api = win.Asc.editor;
const box = win.document.createElement("div");
box.id = "draft-thumbnail-box";
// Off-screen; the size sets the canvas size (×devicePixelRatio)
box.style.cssText = "position:fixed;left:-10000px;top:0;width:320px;height:452px";
win.document.body.appendChild(box);
try {
  api.asc_initPrintPreview(box.id);
  api.asc_drawPrintPreview(0); // page / slide index
  const canvas = box.querySelector("canvas")!; // one canvas
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.8));
} finally {
  api.asc_closePrintPreview();
  box.remove();
}
```

Measured:

| Editor | Canvas (box 320 px wide, DPR 2) | WebP 0.8 | Time |
| --- | --- | --- | --- |
| Document (docx, with a photo) | 640×904 | 33 KB | ~510 ms incl. a 300 ms wait |
| Presentation (pptx) | 640×480 | 25 KB | ~357 ms incl. a 300 ms wait |

- The page is drawn complete and white, regardless of scroll, zoom and the
  editor's dark theme.
- The 300 ms wait was a guess; check whether drawing is synchronous (likely)
  and drop it.
- Downscale to the stored size on our own canvas before encoding: at 240 px
  wide a page is about a tenth of the sizes above.
- Size the box to the page or slide aspect ratio, or the image is letterboxed
  (the 4:3 box above left bands around a 16:9 slide).
- `asc_initPrintPreview(id)` creates a single preview object on the API
  (`this.<minified> ||= new AscCommon.<minified>(this, id)`), and
  `asc_closePrintPreview()` closes it. There is only one per editor, shared
  with the File → Print panel (see Risks).

### Spreadsheets: compose the visible canvases

In the spreadsheet editor `asc_initPrintPreview` throws
(`Cannot read properties of undefined (reading 'store')`): it depends on the
print settings panel's state. Instead, compose the canvases that show the
sheet:

```ts
const doc = frame.contentWindow!.document;
const layers = ["ws-canvas", "ws-canvas-graphic"] // cells, then charts/images
  .map((id) => doc.getElementById(id) as HTMLCanvasElement);
const out = document.createElement("canvas");
out.width = 480;
out.height = Math.round(480 * 0.66);
const ctx = out.getContext("2d")!;
ctx.fillStyle = "#fff";
ctx.fillRect(0, 0, out.width, out.height);
const [base] = layers;
const sw = Math.min(base.width, base.height / 0.66);
for (const layer of layers) ctx.drawImage(layer, 0, 0, sw, sw * 0.66, 0, 0, out.width, out.height);
```

Measured: 480 px wide, 15 KB WebP, 23 ms. It shows what the user sees (row and
column headers included), from the top-left of the visible area. The overlay
canvases (`ws-canvas-overlay`, `ws-canvas-graphic-overlay`: selection) are
left out on purpose.

### Fallback: the main view canvas

Documents and presentations draw the visible area into `#id_viewer` (overlay:
`#id_viewer_overlay`). Reading it worked (4.7 KB at 320 px, 14 ms) but the
image depends on scroll and zoom and includes the grey background around the
page. Use it only if the print preview fails.

### PDF

Not tested. The PDF editor shows a page thumbnails panel, which is the first
place to look; otherwise the main view canvas.

### Not suitable

- Image export (`utils/editor/image-export.ts`): turns the document into a
  PDF and rasterizes it with x2t. Correct, but far too heavy to run after
  edits.
- The editor API has no ready-made document thumbnail. Searched names with
  thumb/preview/snapshot/image: only UI previews (chart, table style, text art,
  font list, theme thumbnails) and viewer thumbnail settings.

## Canvas Readability

`toBlob()` fails with a SecurityError if the canvas is tainted by a
cross-origin image. Document media is served through our own proxies, so the
tested documents (one with a photo) were readable. An image inserted by URL
from another site could still taint the canvas: catch the error and skip the
thumbnail (keep the previous one).

## When to Capture

- After edits settle: about 3 s after the last `saveChanges`, then in
  `requestIdleCallback` (with a timeout).
- When the page is hidden (`visibilitychange` → hidden, `pagehide`), if edits
  arrived since the last capture, so the list is current when the user comes
  back to the home page.
- Not when the document is opened: an unedited document has no draft (drafts
  are stored on the first edit), and a reopened draft already has its image.
- At most one capture at a time; skip it while another is running.

## Storage

Drafts live in the IndexedDB database `office-drafts` (`utils/editor/drafts.ts`).

- Use a new object store `thumbnails`, key = draft id, value = the WebP Blob.
- Not in the `drafts` meta record: `writeDraft()` rebuilds that record from
  scratch, so the image would be dropped on every whole write.
- Not in the `files` store: `loadDraft()` hands every file of a draft to the
  editor.
- Delete it together with the draft (`removeDraft`, pruning) and count its
  size in `listDraftSummaries()`.
- Expose it in `DraftSummary` (e.g. `thumbnail?: Blob`) and show it with
  `URL.createObjectURL`, revoked on unmount.

Adding a store needs a schema change: either bump `office-drafts` to version 2
with an upgrade that creates the store, or (as with `office-fonts` during
development) change version 1 in place and delete the database. To decide
before implementing.

## Risks

- **Shared print preview.** The editor has a single print preview object,
  also used by File → Print. If the print panel were open, our capture would
  draw into it and then close it. Printing is enabled (since 2026-12-06), so
  a capture must be skipped while the print panel is open (and while a print
  is in progress: `utils/editor/print.ts` sees it start).
- **Main-thread time.** Drawing a page takes a few hundred ms at most in the
  tests; capture only when idle and after edits settle. Measure with a large
  document before shipping.
- **Minified internals.** Only exported API names are used
  (`asc_initPrintPreview`, `asc_drawPrintPreview`, `asc_closePrintPreview`)
  and element ids (`id_viewer`, `ws-canvas`, `ws-canvas-graphic`). Re-check
  them after ONLYOFFICE upgrades, along with the WebMCP smoke test.
- **Dark theme.** The print preview is always white. The spreadsheet canvases
  follow the editor theme; either accept that or draw spreadsheets on white
  only in light themes.

## Open Questions

- PDF: confirm a capture method.
- Dark theme: spreadsheet pictures follow the editor theme.
- Large documents: measure the draw time of a heavy first page.
- Whether recent files (local file handles, `utils/recent-files.ts`) should
  get thumbnails too, captured the same way when such a file is opened.
