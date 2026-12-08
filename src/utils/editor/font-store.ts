/**
 * IndexedDB "office-fonts": data for the fonts the editor gets from this
 * device. Separate from "office-db" (recent files) so each keeps its own
 * schema version and can be cleared alone.
 *
 * - thumbnails: font list sprite rows, one record per font, row size and
 *   drawn name, key [size, fontKey, label] (a cache: safe to delete, redrawn
 *   on demand). Rows that look the same (a font without a CJK name in both
 *   sprites) share a record; a changed name is a new key.
 * - files: font files the user added (user data: never cleared by us),
 *   key: SHA-256 of the file.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ParsedFace } from "./font-file";

/** Set on a file installed from the font library (font-library.ts). */
export type LibraryTag = {
  /** The library font it belongs to. */
  id: string;
  /** Other names of the same font (e.g. 思源宋体 for Noto Serif SC). */
  aliases: string[];
  /** Fonts it stands in for (e.g. SimSun): used only where no font has that name. */
  substitutes: string[];
};

export type StoredFontFile = {
  id: string;
  /** File name as added. */
  name: string;
  size: number;
  addedAt: number;
  blob: Blob;
  faces: ParsedFace[];
  library?: LibraryTag;
};

export type ThumbnailRow = { fontKey: string; label: string; row: Uint8Array };
export type CachedThumbnailRow = { key: IDBValidKey; record: ThumbnailRow };

interface FontsDB extends DBSchema {
  thumbnails: { key: string[]; value: ThumbnailRow };
  files: { key: string; value: StoredFontFile };
}

const DB_NAME = "office-fonts";
// Before release: change the schema in place and delete the database in
// DevTools; after release, bump the version and migrate in upgrade().
const DB_VERSION = 1;

let db: Promise<IDBPDatabase<FontsDB>> | null = null;

function getDB() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
  db ??= openDB<FontsDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore("thumbnails");
      database.createObjectStore("files");
    },
    blocking() {
      // Another page wants a newer schema: let it upgrade.
      void db?.then((open) => open.close());
      db = null;
    },
  });
  db.catch(() => (db = null));
  return db;
}

const sizeRange = (size: string) => IDBKeyRange.bound([size], [size, []]);

/** Cached rows of one row size, with their keys (empty when IndexedDB is unavailable). */
export async function readThumbnailRows(size: string): Promise<CachedThumbnailRow[]> {
  try {
    const tx = (await getDB()).transaction("thumbnails");
    const [keys, records] = await Promise.all([
      tx.store.getAllKeys(sizeRange(size)),
      tx.store.getAll(sizeRange(size)),
    ]);
    return records.map((record, i) => ({ key: keys[i]!, record }));
  } catch {
    return [];
  }
}

/** Stores `rows` of one row size and deletes the records with the `stale` keys. */
export async function writeThumbnailRows(size: string, rows: ThumbnailRow[], stale: IDBValidKey[] = []) {
  try {
    const tx = (await getDB()).transaction("thumbnails", "readwrite");
    for (const row of rows) void tx.store.put(row, [size, row.fontKey, row.label]);
    for (const key of stale) void tx.store.delete(key as string[]);
    await tx.done;
  } catch (error) {
    console.warn("[local-fonts] could not cache font list previews:", error);
  }
}

export async function listFontFiles(): Promise<StoredFontFile[]> {
  try {
    return await (await getDB()).getAll("files");
  } catch (error) {
    console.warn("[fonts] could not read added fonts:", error);
    return [];
  }
}

export async function getFontFile(id: string): Promise<StoredFontFile | undefined> {
  return (await getDB()).get("files", id);
}

export async function hasFontFile(id: string) {
  return (await (await getDB()).getKey("files", id)) !== undefined;
}

export async function putFontFile(file: StoredFontFile) {
  await (await getDB()).put("files", file, file.id);
}

export async function deleteFontFile(id: string) {
  await (await getDB()).delete("files", id);
}
