import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Loader2, AlertCircle } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { notifyStorageChanged } from "@/hooks/use-storage-usage";
import { cn } from "@/lib/utils";
import {
  SettingsRow,
  fontPreviewGlyph,
  settingsFocusRing,
} from "@/components/main/settings-section";
import type { StoredFontFile } from "@/utils/editor/font-store";
import type { AddFontResult } from "@/utils/editor/user-fonts";

type Failure = AddFontResult["failed"][number];

function failureText({ name, reason }: Failure) {
  switch (reason) {
    case "duplicate":
      return m.font_file_duplicate({ name });
    case "woff":
      return m.font_file_woff({ name });
    case "too-large":
      return m.font_file_too_large({ name });
    case "storage":
      return m.font_file_storage_error({ name });
    default:
      return m.font_file_invalid({ name });
  }
}

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const previewFamilyName = (id: string) => `added-font-preview-${id.slice(0, 12)}`;

/**
 * Settings section: font files the user adds (stored in this browser). They
 * work in every browser and replace device and editor fonts of the same name.
 */
export function AddedFontsSetting() {
  useLocale();
  const input = useRef<HTMLInputElement>(null);
  const registered = useRef<Map<string, FontFace>>(new Map());
  const [files, setFiles] = useState<StoredFontFile[]>([]);
  const [loadedPreviews, setLoadedPreviews] = useState<Set<string>>(() => new Set());
  const [failed, setFailed] = useState<Failure[]>([]);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const { listAddedFonts } = await import("@/utils/editor/user-fonts");
    const list = await listAddedFonts();
    // Fonts installed from the font library are listed (and removed) there
    setFiles(list.filter((file) => !file.library).sort((a, b) => a.name.localeCompare(b.name)));
  };

  useEffect(() => {
    void refresh();
  }, []);

  // Load each added font file into document.fonts for a live glyph preview.
  useEffect(() => {
    if (typeof FontFace === "undefined" || typeof document === "undefined") return;
    let cancelled = false;
    const activeIds = new Set(files.map((file) => file.id));

    for (const [id, face] of registered.current) {
      if (!activeIds.has(id)) {
        document.fonts.delete(face);
        registered.current.delete(id);
      }
    }

    for (const file of files) {
      if (registered.current.has(file.id)) continue;
      void file.blob
        .arrayBuffer()
        .then((buffer) => new FontFace(previewFamilyName(file.id), buffer).load())
        .then((loaded) => {
          if (cancelled) return;
          document.fonts.add(loaded);
          registered.current.set(file.id, loaded);
          setLoadedPreviews((prev) => {
            if (prev.has(file.id)) return prev;
            const next = new Set(prev);
            next.add(file.id);
            return next;
          });
        })
        .catch(() => {
          // Some collection files (.ttc) cannot be loaded by FontFace; fall back quietly.
        });
    }

    return () => {
      cancelled = true;
    };
  }, [files]);

  useEffect(() => {
    const faces = registered.current;
    return () => {
      if (typeof document === "undefined") return;
      for (const face of faces.values()) {
        document.fonts.delete(face);
      }
      faces.clear();
    };
  }, []);

  // Draws the font list previews of the new fonts while the user is here.
  const prepare = async () => {
    const { loadAddedFonts, prepareFontThumbnails } = await import("@/utils/editor/local-fonts");
    await loadAddedFonts();
    await prepareFontThumbnails();
  };

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const { addFontFiles } = await import("@/utils/editor/user-fonts");
      const result = await addFontFiles(list);
      setAddedCount(result.added.length);
      setFailed(result.failed);
      await refresh();
      notifyStorageChanged();
      if (result.added.length) void prepare();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async (id: string) => {
    const { removeAddedFont } = await import("@/utils/editor/user-fonts");
    await removeAddedFont(id);
    setAddedCount(null);
    setFailed([]);
    await refresh();
    notifyStorageChanged();
  };

  return (
    <SettingsRow
      title={m.font_files()}
      description={m.font_files_description()}
      control={
        <>
          <input
            ref={input}
            type="file"
            accept=".ttf,.otf,.ttc,font/ttf,font/otf,font/collection"
            multiple
            hidden
            onChange={(event) => void add(event.target.files)}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-white px-3.5 py-2 text-sm font-medium shadow-xs transition-colors hover:bg-sidebar-hover disabled:opacity-60 sm:w-auto dark:bg-input/30 dark:hover:bg-input/50",
              settingsFocusRing,
            )}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {m.add_font_files()}
          </button>
        </>
      }
    >
      {addedCount !== null && addedCount > 0 && (
        <p className="text-sm text-text-secondary">
          {m.font_files_added({ count: addedCount })} {m.reopen_to_apply()}
        </p>
      )}

      {failed.length > 0 && (
        <ul
          role="alert"
          className="space-y-1.5 rounded-xl border border-red-200/70 bg-red-50/60 px-4 py-3 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/5 dark:text-red-300"
        >
          {failed.map((failure) => (
            <li key={failure.name} className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{failureText(failure)}</span>
            </li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white shadow-xs dark:bg-white/[0.02]">
          {files.map((file) => {
            const families = [...new Set(file.faces.map((face) => face.family))].join(", ");
            const glyph = fontPreviewGlyph(
              file.faces.flatMap((face) => [face.family, ...face.aliases]),
            );
            const hasPreview = loadedPreviews.has(file.id);
            return (
              <li
                key={file.id}
                className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-sidebar-hover/60"
              >
                <span
                  aria-hidden="true"
                  style={
                    hasPreview
                      ? { fontFamily: `"${previewFamilyName(file.id)}", sans-serif` }
                      : undefined
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-primary/10 text-[15px] leading-none text-primary"
                >
                  {glyph}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{families}</div>
                  <div className="text-xs text-text-secondary truncate">
                    {file.name} · {formatSize(file.size)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void remove(file.id)}
                  title={m.remove_font_file()}
                  aria-label={m.remove_font_file()}
                  className={cn(
                    "p-2 rounded-lg text-text-secondary hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors",
                    settingsFocusRing,
                  )}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsRow>
  );
}
