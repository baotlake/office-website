/**
 * Font files the user adds in the settings. They are kept in this browser
 * (IndexedDB "office-fonts"), never sent anywhere, and work in every browser
 * (no Local Font Access needed). In the editor they take precedence over
 * device fonts and over the editor's own fonts of the same name.
 */
import { FontFileError, parseFontFile } from "./font-file";
import {
  deleteFontFile,
  getFontFile,
  hasFontFile,
  listFontFiles,
  putFontFile,
  type LibraryTag,
  type StoredFontFile,
} from "./font-store";

export type AddFontResult = {
  added: StoredFontFile[];
  failed: { name: string; reason: FontFileError["code"] | "duplicate" | "storage" }[];
};

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Validates and stores font files; files already added are reported as
 * duplicates. With `library` (installed from the font library), a file that
 * is already there gets the library's names and counts as added.
 */
export async function addFontFiles(
  files: Iterable<File>,
  { library }: { library?: LibraryTag } = {},
): Promise<AddFontResult> {
  const result: AddFontResult = { added: [], failed: [] };
  for (const file of files) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const faces = parseFontFile(bytes);
      const id = await sha256(bytes);
      if (await hasFontFile(id)) {
        const existing = library ? await getFontFile(id) : undefined;
        if (existing) {
          const tagged = { ...existing, library };
          await putFontFile(tagged);
          result.added.push(tagged);
        } else {
          result.failed.push({ name: file.name, reason: "duplicate" });
        }
        continue;
      }
      const stored: StoredFontFile = {
        id,
        name: file.name,
        size: bytes.length,
        addedAt: Date.now(),
        blob: new Blob([bytes], { type: "font/sfnt" }),
        faces,
        ...(library ? { library } : {}),
      };
      await putFontFile(stored);
      result.added.push(stored);
    } catch (error) {
      const reason = error instanceof FontFileError ? error.code : "storage";
      if (reason === "storage") console.warn("[fonts] could not add", file.name, error);
      result.failed.push({ name: file.name, reason });
    }
  }
  // Ask the browser not to evict the fonts under storage pressure (granted
  // silently or not at all, depending on the browser's heuristics).
  if (result.added.length) void navigator.storage?.persist?.().catch(() => false);
  return result;
}

export { listFontFiles as listAddedFonts, deleteFontFile as removeAddedFont };
