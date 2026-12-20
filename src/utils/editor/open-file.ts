/**
 * Opening a local file that already has a draft continues the draft (one
 * draft per file; docs/saving.md):
 * - the draft has unsaved edits → continue it (if the file was also changed
 *   elsewhere, the user is told, and saving asks before overwriting);
 * - all its edits are saved and the file is unchanged → continue it too: the
 *   same content, without converting the file again, at the same position;
 * - all saved but the file changed elsewhere → the file is newer: the draft
 *   (a copy of an older version) is removed and the file opened;
 * - all saved but made with another editor version than the one chosen in
 *   the settings → the draft is removed and the file opened with the chosen
 *   one. Only unsaved edits keep a document on the version that recorded
 *   them (they are replayed by it).
 *
 * The same file: the draft's saved location is the same entry as the
 * opened file's handle (Chromium); or, for a draft never saved to a file
 * (e.g. Safari, Firefox: no handles), it was opened from a file with the
 * same name, size and modification time.
 */
import { deleteDraft, hasUnsavedEdits, listDrafts, type DraftMeta } from "./drafts";
import { fileVersion } from "./save";
import { getEditorVersion, getPreferredEditorVersion } from "./versions";
import type { EditorServer } from "./server";

export type DraftChoice =
  | { action: "continue"; id: string; notice: "continued" | "file-changed" | null }
  | { action: "replace"; id: string }
  | { action: "open" };

/** Which draft (most recent first) belongs to `file`, and what to do with it. */
export async function chooseDraft(
  drafts: DraftMeta[],
  file: File,
  handle?: FileSystemFileHandle,
  /** The version chosen in the settings (versions.ts) */
  chosenVersion = getPreferredEditorVersion().id,
): Promise<DraftChoice> {
  const version = fileVersion(file);
  for (const meta of drafts) {
    const location = meta.location;
    let same = false;
    if (location?.kind === "local") {
      same = Boolean(handle) && (await location.handle.isSameEntry(handle!).catch(() => false));
    } else {
      same = meta.source?.name === file.name && meta.source.version === version;
    }
    if (!same) continue;
    // Changed elsewhere since this draft last saw it
    const changed = location ? location.version !== version : false;
    if (hasUnsavedEdits(meta)) {
      return { action: "continue", id: meta.id, notice: changed ? "file-changed" : "continued" };
    }
    const otherVersion = getEditorVersion(meta.editorVersion).id !== chosenVersion;
    return changed || otherVersion
      ? { action: "replace", id: meta.id }
      : { action: "continue", id: meta.id, notice: null };
  }
  return { action: "open" };
}

/**
 * Opens a local file in `server`, or finds the draft to continue: returns
 * its id (open /editor?draft=id), or null when the file was opened (open
 * /editor). Without drafts (no IndexedDB, or it fails), the file is opened.
 */
export async function openLocalFile(
  server: EditorServer,
  file: File,
  { handle, signal }: { handle?: FileSystemFileHandle; signal?: AbortSignal } = {},
): Promise<string | null> {
  const choice = await listDrafts()
    .then((drafts) => chooseDraft(drafts, file, handle))
    .catch((): DraftChoice => ({ action: "open" }));
  signal?.throwIfAborted();
  if (choice.action === "continue") {
    server.openNotice = choice.notice ? { kind: choice.notice, name: file.name } : null;
    return choice.id;
  }
  if (choice.action === "replace") {
    await deleteDraft(choice.id).catch((error) => console.warn("[drafts] could not remove", error));
  }
  await server.open(file, { handle, signal });
  return null;
}
