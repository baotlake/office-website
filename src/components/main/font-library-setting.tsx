import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Download, Library, Loader2, RotateCw, Trash2, X } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { notifyStorageChanged } from "@/hooks/use-storage-usage";
import { cn } from "@/lib/utils";
import { SettingsRow, settingsFocusRing } from "@/components/main/settings-section";
import {
  FONT_LIBRARY,
  getInstallsSnapshot,
  installedLibraryFonts,
  installLibraryFont,
  libraryFontSize,
  removeLibraryFont,
  sortLibraryFonts,
  subscribeInstalls,
  type InstallState,
  type LibraryFont,
} from "@/utils/editor/font-library";

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

// Like fontPreviewGlyph (settings-section.tsx), but from the font's script:
// a Japanese font's names may be all kanji
const PREVIEW_GLYPH: Record<LibraryFont["script"], string> = { zh: "永", ja: "あ", latin: "Aa" };

// Group headings, named in the user's language by Intl.DisplayNames
const SCRIPT_NAME: Record<LibraryFont["script"], { type: "language" | "script"; code: string }> = {
  zh: { type: "language", code: "zh" },
  ja: { type: "language", code: "ja" },
  latin: { type: "script", code: "Latn" },
};

function scriptName(script: LibraryFont["script"], locale: string) {
  const { type, code } = SCRIPT_NAME[script];
  try {
    return new Intl.DisplayNames([locale], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}

const EMPTY_INSTALLS: ReadonlyMap<string, InstallState> = new Map();

/** Names shown in the user's language: the font's own-script name for Chinese and Japanese users. */
function displayName(font: LibraryFont, locale: string) {
  const own = (font.script === "zh" && /^zh/i.test(locale)) || (font.script === "ja" && /^ja/i.test(locale));
  return own && font.localName ? font.localName : font.family;
}

/** Install states, installed fonts and the actions on them, shared by the settings row and the dialog. */
function useFontLibrary() {
  const installs = useSyncExternalStore(subscribeInstalls, getInstallsSnapshot, () => EMPTY_INSTALLS);
  const [installed, setInstalled] = useState<Set<string> | null>(null);
  const [changed, setChanged] = useState(false);

  const refresh = useCallback(async () => {
    const { listAddedFonts } = await import("@/utils/editor/user-fonts");
    setInstalled(installedLibraryFonts(await listAddedFonts()));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Draws the editor's font list previews of the new fonts while the user is here
  const prepare = async () => {
    const { loadAddedFonts, prepareFontThumbnails } = await import("@/utils/editor/local-fonts");
    await loadAddedFonts();
    await prepareFontThumbnails();
  };

  const install = async (font: LibraryFont) => {
    try {
      await installLibraryFont(font);
      setChanged(true);
      void prepare().catch(() => {});
    } catch {
      // Shown from the install state
    } finally {
      await refresh();
      notifyStorageChanged();
    }
  };

  const remove = async (font: LibraryFont) => {
    await removeLibraryFont(font);
    setChanged(true);
    await refresh();
    notifyStorageChanged();
  };

  return { installs, installed, changed, install, remove };
}

type Library = ReturnType<typeof useFontLibrary>;

function FontRow({ font, library, locale }: { font: LibraryFont; library: Library; locale: string }) {
  const state = library.installs.get(font.id);
  const isInstalled = !!library.installed?.has(font.id) && state?.status !== "downloading";
  const name = displayName(font, locale);
  const separator = /^(zh|ja)/i.test(locale) ? "、" : ", ";
  const progress =
    state?.status === "downloading" && state.total > 0 ? Math.round((state.loaded / state.total) * 100) : null;

  return (
    <li className="relative px-4 py-3">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-[15px] leading-none text-primary"
        >
          {PREVIEW_GLYPH[font.script]}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-sm font-medium">{name}</span>
            {name !== font.family && <span className="truncate text-xs text-text-secondary">{font.family}</span>}
          </div>
          <div className="truncate text-xs text-text-secondary">
            {m.font_substitutes({ names: font.substitutes.slice(0, 4).join(separator) })}
          </div>
          <div className="text-xs text-text-secondary">
            {formatSize(libraryFontSize(font))} ·{" "}
            <a
              href={font.source}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("underline-offset-2 hover:underline", settingsFocusRing)}
            >
              {font.license}
            </a>
          </div>
        </div>
        {state?.status === "downloading" ? (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-text-secondary tabular-nums">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {m.font_downloading({ percent: progress ?? 0 })}
          </span>
        ) : isInstalled ? (
          <div className="flex shrink-0 items-center gap-1">
            <span className="flex items-center gap-1 text-xs text-text-secondary">
              <Check className="h-3.5 w-3.5 text-primary" />
              {m.font_installed()}
            </span>
            <button
              type="button"
              onClick={() => void library.remove(font)}
              title={m.remove_font_file()}
              aria-label={m.remove_font_file()}
              className={cn(
                "rounded-lg p-2 text-text-secondary transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20",
                settingsFocusRing,
              )}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void library.install(font)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium shadow-xs transition-colors hover:bg-sidebar-hover dark:bg-input/30 dark:hover:bg-input/50",
              settingsFocusRing,
            )}
          >
            {state?.status === "failed" ? <RotateCw className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
            {state?.status === "failed" ? m.font_retry() : m.font_install()}
          </button>
        )}
      </div>
      {state?.status === "failed" && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-red-600 dark:text-red-300">
          <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
          {m.font_install_failed({ name })}
        </p>
      )}
      {progress !== null && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-primary/10" aria-hidden="true">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
        </div>
      )}
    </li>
  );
}

/** Every library font, grouped by script (the user's first). */
function FontLibraryDialog({ library, onClose }: { library: Library; onClose: () => void }) {
  const locale = useLocale();
  const groups = useMemo(() => {
    const byScript = new Map<LibraryFont["script"], LibraryFont[]>();
    for (const font of sortLibraryFonts(FONT_LIBRARY, locale)) {
      byScript.set(font.script, [...(byScript.get(font.script) ?? []), font]);
    }
    return [...byScript];
  }, [locale]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="font-library-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-white shadow-xl animate-in zoom-in-95 duration-150 sm:max-h-[85vh] sm:max-w-xl sm:rounded-2xl dark:bg-[#18181b]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/80 px-5 py-4">
          <div className="min-w-0">
            <h2 id="font-library-title" className="text-base font-semibold text-foreground">
              {m.font_library()}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">{m.font_library_description()}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={m.close()}
            autoFocus
            className={cn(
              "rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-sidebar-hover hover:text-foreground",
              settingsFocusRing,
            )}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
          {groups.map(([script, fonts]) => (
            <section key={script} aria-label={scriptName(script, locale)}>
              <h3 className="sticky top-0 z-10 bg-white/95 px-5 pt-3 pb-1.5 text-xs font-semibold text-text-secondary backdrop-blur dark:bg-[#18181b]/95">
                {scriptName(script, locale)}
              </h3>
              <ul className="divide-y divide-border/70 px-1">
                {fonts.map((font) => (
                  <FontRow key={font.id} font={font} library={library} locale={locale} />
                ))}
              </ul>
            </section>
          ))}
        </div>
        {library.changed && (
          <p className="border-t border-border/80 px-5 py-3 text-xs text-text-secondary">{m.reopen_to_apply()}</p>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Settings section: open-source fonts the user can install (downloaded only
 * when asked), for fonts documents use that aren't on this device. The page
 * lists only what's installed or installing; the library opens in a dialog.
 */
export function FontLibrarySetting() {
  const locale = useLocale();
  const library = useFontLibrary();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  // Installed, installing, or failed (to retry or see why)
  const shown = sortLibraryFonts(FONT_LIBRARY, locale).filter(
    (font) => library.installed?.has(font.id) || library.installs.has(font.id),
  );

  return (
    <SettingsRow
      title={m.font_library()}
      description={m.font_library_description()}
      control={
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className={cn(
            "flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium shadow-xs transition-colors hover:bg-sidebar-hover dark:bg-input/30 dark:hover:bg-input/50",
            settingsFocusRing,
          )}
        >
          <Library className="h-4 w-4" />
          {m.font_library_show()}
        </button>
      }
    >
      {shown.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-white shadow-xs dark:bg-white/[0.02]">
          {shown.map((font) => (
            <FontRow key={font.id} font={font} library={library} locale={locale} />
          ))}
        </ul>
      )}
      {library.changed && <p className="text-sm text-text-secondary">{m.reopen_to_apply()}</p>}
      {open && typeof document !== "undefined" && <FontLibraryDialog library={library} onClose={close} />}
    </SettingsRow>
  );
}
