import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { DocumentLocation } from "./save";

/**
 * Persistent drafts: the document as it was opened (Editor.bin, or the PDF,
 * plus media) and the edits the editor has sent since, in order. Replaying
 * the edits on the opened document restores it, as DocumentServer does for a
 * document that has unsaved changes.
 */
export interface DraftMeta {
  id: string;
  title: string;
  fileType: string;
  /** Names the stored Editor.bin: the stored edits apply to this base */
  base: string;
  /** Number of stored edits */
  count: number;
  /** Where the user was in the document (see view-position.ts) */
  view?: unknown;
  /** Counts the edits ever made (unlike `count`, never goes down) */
  revision?: number;
  /** The last save to a file, and the revision it contained */
  saved?: SavedRevision;
  /** Where the document is saved (see save.ts) */
  location?: DocumentLocation;
  /** The file it was opened from, as it was then (to find the draft when it is opened again) */
  source?: FileSource;
  /**
   * The editor version that recorded its edits (versions.ts); it is opened
   * with that one. None: made before versions were recorded (9.3).
   */
  editorVersion?: string;
  /**
   * The file the last Ctrl+S produced (saved to a file or not), stored with
   * the draft: while `revision` is still this one, the draft can be opened
   * from it with another editor version (its edits need the version that
   * recorded them).
   */
  snapshot?: DraftSnapshot;
  createdAt: number;
  updatedAt: number;
}

export interface DraftSnapshot {
  /** The draft's revision it contains */
  revision: number;
  /** Its format, e.g. "docx" */
  ext: string;
}

export interface FileSource {
  name: string;
  /** Modification time and size (save.ts fileVersion) */
  version: string;
}

export interface SavedRevision {
  revision: number;
  at: number;
}

/** Whether a draft has edits that are not in a file: such a draft is never removed automatically. */
export function hasUnsavedEdits(meta: Pick<DraftMeta, "revision" | "saved">) {
  return (meta.revision ?? 0) > (meta.saved?.revision ?? 0);
}

export interface DraftData {
  meta: DraftMeta;
  files: Map<string, Uint8Array>;
  changes: string[];
  /** The file of `meta.snapshot`, if stored */
  snapshot?: Blob;
}

interface DraftsDB extends DBSchema {
  drafts: { key: string; value: DraftMeta; indexes: { updatedAt: number } };
  /**
   * [draft id, path]: "Editor.bin" (gzip-compressed) or "media/…" (as is:
   * images are compressed already), and "~snapshot" (the file of
   * DraftMeta.snapshot, as is). Blobs: large ones are kept out of the
   * database's records and read only when needed.
   */
  files: { key: [string, string]; value: Blob };
  /** [draft id, index]: one serialized edit */
  changes: { key: [string, number]; value: string };
  /** Draft id → a small picture of its first page (see thumbnail.ts) */
  thumbnails: { key: string; value: Blob };
}

const STORES = ["drafts", "files", "changes", "thumbnails"] as const;

const DB_NAME = "office-drafts";
/** Drafts whose edits are all saved to a file are copies: kept for a while to continue from */
const MAX_SAVED_DRAFTS = 20;
const MAX_SAVED_AGE = 30 * 24 * 60 * 60 * 1000;

let dbPromise: Promise<IDBPDatabase<DraftsDB>> | null = null;

function getDB() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available"));
  }
  dbPromise ??= openDrafts().then(async (db) => {
    if (STORES.every((name) => db.objectStoreNames.contains(name))) return db;
    // A database made before a store was added (during development: its
    // drafts are test data, so it is rebuilt rather than migrated)
    db.close();
    await deleteDB(DB_NAME, {
      // A tab still running code from before the `blocking` handler below
      // keeps the database open: drafts wait until that tab is reloaded.
      blocked: () => console.warn("[drafts] rebuilding the database: close or reload the other editor tabs"),
    });
    return openDrafts();
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

async function openDrafts() {
  const db: IDBPDatabase<DraftsDB> = await openDB<DraftsDB>(DB_NAME, 1, {
    upgrade(db) {
      db.createObjectStore("drafts", { keyPath: "id" }).createIndex("updatedAt", "updatedAt");
      db.createObjectStore("files");
      db.createObjectStore("changes");
      db.createObjectStore("thumbnails");
    },
    // Another tab deletes or upgrades the database: let it, and reopen later
    blocking() {
      db.close();
      if (dbPromise) void dbPromise.then((current) => current === db && (dbPromise = null), () => {});
    },
  });
  return db;
}

// Writes run one at a time, in the order the editor sent them; reads wait
// for the writes queued before them.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch((error) => {
    console.warn("[drafts] write failed", error);
  });
  return result;
}

/** Editor.bin is stored compressed; it shrinks to about 10–20 %. */
const BASE = "Editor.bin";
/** Not an editor file: kept apart from them (see DraftMeta.snapshot) */
const SNAPSHOT = "~snapshot";

async function pipe(data: Blob, transform: CompressionStream | DecompressionStream) {
  return new Response(data.stream().pipeThrough(transform)).blob();
}

/** The stored form of a file: Editor.bin compressed, media as they are. */
function encodeFile(path: string, data: Uint8Array): Promise<Blob> {
  const blob = new Blob([data as Uint8Array<ArrayBuffer>]);
  return path === BASE ? pipe(blob, new CompressionStream("gzip")) : Promise.resolve(blob);
}

/** Throws when the stored Editor.bin is damaged (gzip checks its data). */
async function decodeFile(path: string, blob: Blob): Promise<Uint8Array> {
  const data = path === BASE ? await pipe(blob, new DecompressionStream("gzip")) : blob;
  return new Uint8Array(await data.arrayBuffer());
}

async function encodeFiles(files: Map<string, Uint8Array>) {
  return Promise.all([...files].map(async ([path, data]) => [path, await encodeFile(path, data)] as const));
}

function upTo(id: string) {
  return IDBKeyRange.bound([id, ""], [id, "￿"]);
}

function changesFrom(id: string, index: number) {
  return IDBKeyRange.bound([id, index], [id, Infinity]);
}

export interface DraftState {
  title: string;
  fileType: string;
  base: string;
  view?: unknown;
  revision: number;
  saved?: SavedRevision;
  location?: DocumentLocation;
  source?: FileSource;
  editorVersion?: string;
  files: Map<string, Uint8Array>;
  changes: string[];
}

/**
 * Replaces the whole draft with `getState()`, read when the write runs (so it
 * includes every edit made before then). `getState` returns null to skip.
 */
export function writeDraft(id: string, getState: () => DraftState | null) {
  return enqueue(async () => {
    const state = getState();
    if (!state) return false;
    // Before the transaction: it would commit while waiting for anything else
    const files = await encodeFiles(state.files);
    const db = await getDB();
    const now = Date.now();
    const tx = db.transaction(["drafts", "files", "changes"], "readwrite");
    const drafts = tx.objectStore("drafts");
    const fileStore = tx.objectStore("files");
    const changeStore = tx.objectStore("changes");
    const previous = await drafts.get(id);
    // The snapshot outlives rewrites of the document (it is the whole file)
    const snapshot = previous?.snapshot ? await fileStore.get([id, SNAPSHOT]) : undefined;
    await Promise.all([
      drafts.put({
        id,
        title: state.title,
        fileType: state.fileType,
        base: state.base,
        view: state.view ?? previous?.view,
        revision: state.revision,
        saved: state.saved,
        location: state.location,
        source: state.source,
        editorVersion: state.editorVersion,
        snapshot: snapshot ? previous?.snapshot : undefined,
        count: state.changes.length,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
      }),
      fileStore.delete(upTo(id)),
      changeStore.delete(changesFrom(id, 0)),
      ...(snapshot ? [fileStore.put(snapshot, [id, SNAPSHOT])] : []),
      ...files.map(([path, blob]) => fileStore.put(blob, [id, path])),
      ...state.changes.map((change, i) => changeStore.put(change, [id, i])),
      tx.done,
    ]);
    await pruneDrafts(db, id);
    return true;
  });
}

export function addDraftFile(id: string, path: string, data: Uint8Array) {
  return enqueue(async () => {
    const blob = await encodeFile(path, data);
    const db = await getDB();
    const tx = db.transaction(["drafts", "files"], "readwrite");
    if (!(await tx.objectStore("drafts").getKey(id))) throw new DraftGapError(id);
    await Promise.all([tx.objectStore("files").put(blob, [id, path]), tx.done]);
  });
}

/** A write found that an earlier write for the draft is missing. */
export class DraftGapError extends Error {
  constructor(id: string) {
    super(`Draft ${id} is missing earlier writes`);
    this.name = "DraftGapError";
  }
}

/**
 * Sets the edits from index `start` on to `changes` (dropping any stored
 * after them). Writing the same range again changes nothing. Fails with
 * DraftGapError, without writing, when the stored draft has another base
 * (`changes` apply to a different Editor.bin, e.g. after a checkpoint whose
 * write failed) or fewer than `start` edits: the draft then keeps an older,
 * consistent state.
 */
export function writeDraftChanges(
  id: string,
  base: string,
  start: number,
  changes: string[],
  revision: number,
) {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction(["drafts", "changes"], "readwrite");
    const drafts = tx.objectStore("drafts");
    const store = tx.objectStore("changes");
    const meta = await drafts.get(id);
    if (!meta || meta.base !== base || meta.count < start) {
      tx.abort();
      await tx.done.catch(() => {});
      throw new DraftGapError(id);
    }
    await store.delete(changesFrom(id, start));
    await Promise.all(changes.map((change, i) => store.put(change, [id, start + i])));
    await drafts.put({ ...meta, count: start + changes.length, revision, updatedAt: Date.now() });
    await tx.done;
  });
}

/**
 * Remembers where the user is in a stored draft. Only the record changes
 * (not its update time): a draft that is not stored yet is left alone, its
 * first write includes the position.
 */
export function saveDraftView(id: string, view: unknown) {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction("drafts", "readwrite");
    const meta = await tx.store.get(id);
    if (meta) await tx.store.put({ ...meta, view });
    await tx.done;
  });
}

/**
 * Records a save to a file: the revision it contained and where it went.
 * A draft that is not stored is left alone (its first write includes them).
 */
export function markDraftSaved(
  id: string,
  saved: SavedRevision,
  location: DocumentLocation | undefined,
  /** The file's name, when saved under another one */
  renamed?: { title: string; fileType: string },
) {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction("drafts", "readwrite");
    const meta = await tx.store.get(id);
    if (meta) await tx.store.put({ ...meta, ...renamed, saved, location });
    await tx.done;
  });
}

/**
 * Stores the file a save produced as the draft's snapshot (DraftMeta.snapshot).
 * A draft that is not stored is left alone: never edited, it has nothing to
 * keep.
 */
export function saveDraftSnapshot(id: string, snapshot: DraftSnapshot, data: Uint8Array) {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction(["drafts", "files"], "readwrite");
    const meta = await tx.objectStore("drafts").get(id);
    if (!meta || (meta.revision ?? 0) < snapshot.revision) {
      tx.abort();
      await tx.done.catch(() => {});
      return false;
    }
    await Promise.all([
      tx.objectStore("files").put(new Blob([data as Uint8Array<ArrayBuffer>]), [id, SNAPSHOT]),
      tx.objectStore("drafts").put({ ...meta, snapshot }),
      tx.done,
    ]);
    return true;
  });
}

export function loadDraft(id: string): Promise<DraftData | null> {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction(["drafts", "files", "changes"]);
    const meta = await tx.objectStore("drafts").get(id);
    if (!meta) return null;
    const stored: [string, Blob][] = [];
    let snapshot: Blob | undefined;
    let cursor = await tx.objectStore("files").openCursor(upTo(id));
    while (cursor) {
      if (cursor.key[1] === SNAPSHOT) snapshot = cursor.value;
      else stored.push([cursor.key[1], cursor.value]);
      cursor = await cursor.continue();
    }
    const changes = await tx.objectStore("changes").getAll(changesFrom(id, 0));
    if (!meta.base || !stored.some(([path]) => path === BASE) || changes.length !== meta.count) {
      console.warn("[drafts] incomplete draft", id, meta, stored.length, changes.length);
      return null;
    }
    // After the transaction: reading blobs is not a database request
    let files: Map<string, Uint8Array>;
    try {
      files = new Map(
        await Promise.all(stored.map(async ([path, blob]) => [path, await decodeFile(path, blob)] as const)),
      );
    } catch (error) {
      console.warn("[drafts] damaged draft", id, error);
      return null;
    }
    return { meta, files, changes, snapshot: meta.snapshot ? snapshot : undefined };
  });
}

/**
 * Stores the picture of a draft. Skipped (false) when the draft is not
 * stored: its first write failed, or it was deleted meanwhile.
 */
export function saveDraftThumbnail(id: string, thumbnail: Blob) {
  return enqueue(async () => {
    const db = await getDB();
    const tx = db.transaction(["drafts", "thumbnails"], "readwrite");
    if (!(await tx.objectStore("drafts").getKey(id))) {
      await tx.done;
      return false;
    }
    await Promise.all([tx.objectStore("thumbnails").put(thumbnail, id), tx.done]);
    return true;
  });
}

export function hasDraftThumbnail(id: string) {
  return enqueue(async () => Boolean(await (await getDB()).getKey("thumbnails", id)));
}

export function listDrafts(): Promise<DraftMeta[]> {
  return enqueue(async () => {
    const db = await getDB();
    return (await db.getAllFromIndex("drafts", "updatedAt")).reverse();
  });
}

export interface DraftSummary extends DraftMeta {
  /** Bytes stored: files as stored (Editor.bin compressed) plus the edits */
  size: number;
  /** Open in another tab: deleting it there would lose that tab's edits */
  inUse: boolean;
  /** A picture of its first page (WebP), if one was taken */
  thumbnail?: Blob;
  /** Has edits that are not saved to a file */
  unsaved: boolean;
}

/** Stored drafts, most recent first, with their size, for the settings page. */
export function listDraftSummaries(): Promise<DraftSummary[]> {
  return enqueue(async () => {
    const db = await getDB();
    // Before the transaction: it closes when awaiting anything but its own requests
    const busy = await draftsOpenElsewhere();
    const tx = db.transaction(["drafts", "files", "changes", "thumbnails"]);
    const drafts = (await tx.objectStore("drafts").index("updatedAt").getAll()).reverse();
    const result: DraftSummary[] = [];
    for (const meta of drafts) {
      const [files, changes, thumbnail] = await Promise.all([
        tx.objectStore("files").getAll(upTo(meta.id)),
        tx.objectStore("changes").getAll(changesFrom(meta.id, 0)),
        tx.objectStore("thumbnails").get(meta.id),
      ]);
      const size =
        files.reduce((sum, file) => sum + storedSize(file), 0) +
        changes.reduce((sum, change) => sum + storedSize(change), 0) +
        storedSize(thumbnail);
      const updatedAt = validTime(meta.updatedAt) ?? validTime(meta.createdAt) ?? 0;
      result.push({
        ...meta,
        updatedAt,
        size,
        inUse: busy.has(meta.id),
        thumbnail: thumbnail instanceof Blob ? thumbnail : undefined,
        unsaved: hasUnsavedEdits(meta),
      });
    }
    return result;
  });
}

/**
 * Bytes a stored value takes. Drafts written by earlier versions may hold
 * byte arrays instead of Blobs; anything else counts as nothing.
 */
function storedSize(value: unknown): number {
  if (value instanceof Blob) return value.size;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
  // IndexedDB keeps strings as UTF-16
  if (typeof value === "string") return value.length * 2;
  return 0;
}

function validTime(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Ids of the drafts another tab holds the lock of (see lockDraft). */
async function draftsOpenElsewhere(): Promise<Set<string>> {
  if (typeof navigator === "undefined" || !navigator.locks) return new Set();
  try {
    const { held = [] } = await navigator.locks.query();
    return new Set(
      held
        .map((lock) => lock.name ?? "")
        .filter((name) => name.startsWith(LOCK_PREFIX))
        .map((name) => name.slice(LOCK_PREFIX.length))
        // This tab's own lock stays after leaving the editor: not in use
        .filter((id) => id !== heldLock?.id),
    );
  } catch {
    return new Set();
  }
}

export function deleteDraft(id: string) {
  return enqueue(async () => removeDraft(await getDB(), id));
}

async function removeDraft(db: IDBPDatabase<DraftsDB>, id: string) {
  const tx = db.transaction(["drafts", "files", "changes", "thumbnails"], "readwrite");
  await Promise.all([
    tx.objectStore("drafts").delete(id),
    tx.objectStore("files").delete(upTo(id)),
    tx.objectStore("changes").delete(changesFrom(id, 0)),
    tx.objectStore("thumbnails").delete(id),
    tx.done,
  ]);
}

/**
 * Removes old drafts whose edits are all saved to a file (keeping the most
 * recent ones). A draft with unsaved edits may be the only copy of them: it
 * is only removed by the user. `keep` is never removed.
 */
async function pruneDrafts(db: IDBPDatabase<DraftsDB>, keep: string) {
  const saved = (await db.getAllFromIndex("drafts", "updatedAt"))
    .reverse()
    .filter((draft) => !hasUnsavedEdits(draft));
  const now = Date.now();
  const stale = saved.filter(
    (draft, i) => draft.id !== keep && (i >= MAX_SAVED_DRAFTS || now - draft.updatedAt > MAX_SAVED_AGE),
  );
  for (const draft of stale) await removeDraft(db, draft.id);
}

const LOCK_PREFIX = "office-draft:";
let heldLock: { id: string; release: () => void } | null = null;

/**
 * Locks the draft for this tab, so that only one tab writes to it; the lock
 * on the previous draft is released. Resolves false when another tab holds it.
 */
export function lockDraft(id: string): Promise<boolean> {
  if (heldLock?.id === id) return Promise.resolve(true);
  heldLock?.release();
  heldLock = null;
  if (typeof navigator === "undefined" || !navigator.locks) return Promise.resolve(true);
  return new Promise((resolve) => {
    navigator.locks
      .request(`${LOCK_PREFIX}${id}`, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(false);
          return;
        }
        return new Promise<void>((release) => {
          heldLock = { id, release };
          resolve(true);
        });
      })
      .catch(() => resolve(true));
  });
}
