# Saving

How documents are saved to files, and how the design leaves room for cloud
storage (Google Drive, Dropbox, OneDrive; planned in the README).

Status: local files implemented 2026-12-06 (`utils/editor/save.ts`,
`components/editor/save-toasts.ts`, server changes in `utils/editor/server.ts`).
Cloud storage: not started.

## Model

- **The draft is the working copy.** Every edit is stored in the browser
  first (`utils/editor/drafts.ts`), so nothing depends on a file being
  writable or a network being up. This is the local-first part.
- **A location is where the document is saved.** Saving writes the working
  copy there. Today: a local file (`FileSystemFileHandle`, Chromium). Later:
  a cloud file. A draft may have no location (new document, template, URL,
  a file opened without a handle).
- **Save state** is kept with the draft (`DraftMeta`):
  - `revision`: counts the edits ever made (each `saveChanges` batch that
    changes the document; unlike `count` it never goes down, so an undo
    followed by an edit is still a change);
  - `saved: { revision, at }`: the revision the last save contained;
  - `location`: where it was saved, with `version` (the file's modification
    time and size when last seen) to detect changes made elsewhere.
  - A draft has unsaved edits when `revision > saved.revision`
    (`hasUnsavedEdits`). An opened, unedited document has revision 0: saved.

## What an export is for

Printing, File → Download as and saving all make the editor send the same
`downloadas` request (`c: "save"`, the target format). They are told apart
by marks set by editor patches (`utils/editor/print.ts`):

| User action | Editor call | Mark | Server does |
| --- | --- | --- | --- |
| File → Print, Ctrl+P, quick print | `asc_Print` | print | answers with the PDF's URL |
| File → Download as | `asc_DownloadAs`, `asc_DownloadOrigin` | download | downloads (images via PDF) |
| Ctrl+S, Save button | internal save function (`asc_Save` is an alias of it; Ctrl+S calls it directly) | none | saves (below) |

An unmarked export with `c: "save"` or `"savefromorigin"` is a save. A mark
expires after 60 s and is used by one export. Our own checkpoint export
(Editor.bin) is recognized before any of this.

## Saving

`createSaver` (save.ts), called by the server through `saveHandler`. The
handler is called when the export starts, before conversion, so that a
permission prompt can still use the key press's user activation; the file
data follows as a promise.

1. The location is a local file of the same format → write it back:
   - write permission: query, then request (needs user activation; if the
     request fails, a toast asks "Save to x?" and the click retries);
   - the file is gone → save as (step 2);
   - the file changed since we last saw it (`version`) → ask: overwrite,
     save a copy, or neither;
   - write with `createWritable()`, then record the new version.
2. Otherwise (no location, or a different format, e.g. a .doc saved as
   docx, which is never written into the .doc) → save as:
   `showSaveFilePicker` with the suggested name; without user activation a
   toast asks "Choose where to save x" and the click opens the picker. The
   picked file becomes the location and is added to the recent files.
3. No File System Access API (Safari, Firefox), or the user cancels → no
   file: a toast says the edits are kept in this browser, with "Download a
   copy". Saving never downloads by itself any more.

On success the server records `saved = { revision at export start }` and
the location (`markDraftSaved`). An edit made while the user answers a
prompt is newer than the saved revision, so the draft stays unsaved.

Answers to the editor: `ok` once the file is produced (the editor's own
"saving" state ends), whatever the user then does with the prompts;
`error` if the conversion failed.

### The spreadsheet editor's macro bookkeeping

After its first save, the spreadsheet editor sends a batch of two changes:
a 14-byte marker and its macro settings (a change holding `macrosArray`).
It is not a user edit, so it does not unsave the document
(`isBookkeepingBatch`); the changes are still stored and replayed. Seen
only once per document; documents and presentations don't send it.

## Opening a file that has a draft

One draft per file (`utils/editor/open-file.ts`), decided 2026-12-06:

| Draft | File changed elsewhere | Opening the file |
| --- | --- | --- |
| unsaved edits | no | continues the draft (toast "Continuing your unsaved edits") |
| unsaved edits | yes | continues the draft, with a warning; saving asks before overwriting |
| all saved | no | continues the draft (same content, no conversion, same position) |
| all saved | yes | removes the draft, opens the file |

The same file: the draft's location `isSameEntry` the opened handle; or,
for a draft with no location (no handles: Safari, Firefox), the file it
was opened from had the same name, size and modification time (`source`).

## Saved under another name

When a save picks a file with another name (save as, or a .doc saved as
.docx), the document takes that name: the server sends the editor a
`meta` message with the title (as DocumentServer does after a rename), so
the header and later exports use it; the draft's title and file type
follow.

## Cleaning up drafts

A draft whose edits are all saved is a copy: removed automatically after
30 days, or beyond the 20 most recent such drafts. A draft with unsaved
edits may be the only copy and is never removed automatically, only by the
user (settings → drafts). The drafts lists mark it "Unsaved". There is no
setting to turn cleanup off: it only removes copies.

## Verified (2026-12-06, headless Chrome against the dev server)

The file picker was stubbed to return an OPFS file (a real writable
`FileSystemFileHandle`).

- Document from a template, edited, Ctrl+S: picker with "checklist.docx",
  a valid DOCX written (1.68 MB, starts with PK), toast "Saved to …", state
  saved; draft record has revision, saved revision and the handle.
- Edited again, Ctrl+S: written back without the picker.
- File changed elsewhere, Ctrl+S: conflict toast (Save a copy / Overwrite);
  Overwrite wrote it.
- File → Download as DOCX: still a download; the saved file untouched.
- Spreadsheet (after the bookkeeping fix) and presentation: saved, state
  saved.
- Home page: the unsaved draft is marked, the saved one is not.
- Reopening a local file from the home page picker: unedited → the file;
  unsaved edits → the same draft with the toast; saved and unchanged →
  the same draft; changed elsewhere → the draft removed, the file opened.

Not verified:

- A real permission prompt and save picker, and whether the key press's
  user activation is still valid when they open (headless Chrome can't show
  them). If not, the toast's button is the fallback.
- PDF documents (`savefromorigin`) and legacy formats (.doc/.xls/.ppt):
  what the editor asks for on Ctrl+S.
- Safari and Firefox (the "kept in this browser" toast).

## Cloud storage (next)

Each provider implements the same steps as the local file:

```ts
interface StorageProvider {
  kind: "gdrive" | "dropbox" | "onedrive";
  open(ref): Promise<{ file: File; version: string }>;
  save(ref, data: Blob, { expectedVersion }): Promise<{ version: string }>; // conflict if changed
  saveAs(name: string, data: Blob): Promise<{ ref; version: string }>;
  permission(ref): Promise<"granted" | "prompt" | "denied">;
}
```

- `DocumentLocation` gets a cloud variant (`kind`, file id, name,
  `version` = Drive revision / Dropbox `rev` / OneDrive `eTag`). Tokens are
  kept apart from drafts, in the browser only.
- Authorization in the browser (OAuth with PKCE), no server: the site is
  deployed as static files (README). Google Drive with the `drive.file`
  scope (only files the user picked). The Uppy plugins in package.json
  need a Companion server and can only import files, not save back.
- Cloud files may later save automatically (per location policy); local
  files are written only when the user saves.

## Other follow-ups

- Leaving the page warns whenever the document was edited
  (`beforeunload`, kept as is on purpose); it could warn only when there are
  unsaved edits.
- Drafts with unsaved edits that are old: a prompt to download or delete
  them, instead of keeping them forever.
- One "documents" list on the home page (location + draft) instead of
  recent files and drafts separately. `recent-files.ts` keys files by name,
  so two files with the same name in different folders replace each other.
