import { useEffect, useRef, useState } from "react";
import { FilePlus2, Trash2, FileType } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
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

/**
 * Settings section: font files the user adds (stored in this browser). They
 * work in every browser and replace device and editor fonts of the same name.
 */
export function AddedFontsSetting() {
  useLocale();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<StoredFontFile[]>([]);
  const [failed, setFailed] = useState<Failure[]>([]);
  const [addedCount, setAddedCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const { listAddedFonts } = await import("@/utils/editor/user-fonts");
    const list = await listAddedFonts();
    setFiles(list.sort((a, b) => a.name.localeCompare(b.name)));
  };

  useEffect(() => {
    void refresh();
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
  };

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <FileType className="w-5 h-5 text-primary" />
        <h2>{m.font_files()}</h2>
      </div>
      <p className="text-sm text-text-secondary">{m.font_files_description()}</p>

      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          type="file"
          accept=".ttf,.otf,.ttc,font/ttf,font/otf,font/collection"
          multiple
          hidden
          onChange={(event) => void add(event.target.files)}
        />
        <button
          disabled={busy}
          onClick={() => input.current?.click()}
          className="flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-semibold transition-all border-border hover:border-primary/20 hover:bg-sidebar-hover disabled:opacity-60"
        >
          <FilePlus2 className="w-4 h-4 text-primary" />
          {m.add_font_files()}
        </button>
        {addedCount !== null && addedCount > 0 && (
          <span className="text-sm text-text-secondary">
            {m.font_files_added({ count: addedCount })} {m.reopen_to_apply()}
          </span>
        )}
      </div>

      {failed.length > 0 && (
        <ul className="space-y-1 text-sm text-red-600 dark:text-red-400">
          {failed.map((failure) => (
            <li key={failure.name}>{failureText(failure)}</li>
          ))}
        </ul>
      )}

      {files.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {files.map((file) => {
            const families = [...new Set(file.faces.map((face) => face.family))].join(", ");
            return (
              <li key={file.id} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold truncate">{families}</div>
                  <div className="text-xs text-text-secondary truncate">
                    {file.name} · {formatSize(file.size)}
                  </div>
                </div>
                <button
                  onClick={() => void remove(file.id)}
                  title={m.remove_font_file()}
                  aria-label={m.remove_font_file()}
                  className="p-2 rounded-lg text-text-secondary hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
