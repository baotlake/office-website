import { useCallback, useEffect, useState } from "react";
import type { DraftSummary } from "@/utils/editor/drafts";

/**
 * What the user keeps in this browser and can clean up: drafts and added
 * font files. (The editor's own cached files are not counted: the user can't
 * remove them.)
 */
export interface StorageUsage {
  drafts: DraftSummary[];
  draftsSize: number;
  fontFiles: number;
  fontsSize: number;
  total: number;
}

const CHANGED = "office-storage-changed";

/** Tells every useStorageUsage() on the page to read the usage again. */
export function notifyStorageChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

async function readUsage(): Promise<StorageUsage> {
  const [{ listDraftSummaries }, { listAddedFonts }] = await Promise.all([
    import("@/utils/editor/drafts"),
    import("@/utils/editor/user-fonts"),
  ]);
  const [drafts, fonts] = await Promise.all([
    listDraftSummaries().catch((error) => {
      console.warn("[storage] could not list drafts:", error);
      return [] as DraftSummary[];
    }),
    listAddedFonts().catch(() => []),
  ]);
  const draftsSize = drafts.reduce((sum, draft) => sum + draft.size, 0);
  const fontsSize = fonts.reduce(
    (sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0),
    0,
  );
  return { drafts, draftsSize, fontFiles: fonts.length, fontsSize, total: draftsSize + fontsSize };
}

/**
 * Storage usage, read on mount, when the window regains focus (another tab
 * may have added a draft) and after notifyStorageChanged().
 */
export function useStorageUsage() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);

  const refresh = useCallback(async () => {
    const next = await readUsage();
    setUsage(next);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    window.addEventListener("focus", onChange);
    window.addEventListener(CHANGED, onChange);
    return () => {
      window.removeEventListener("focus", onChange);
      window.removeEventListener(CHANGED, onChange);
    };
  }, [refresh]);

  return { usage, refresh };
}

/** Deletes drafts, then updates every usage display. */
export async function deleteDrafts(ids: string[]) {
  const { deleteDraft } = await import("@/utils/editor/drafts");
  try {
    for (const id of ids) await deleteDraft(id);
  } finally {
    notifyStorageChanged();
  }
}
