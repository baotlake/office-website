import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Trash2, X } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/utils/recent-files";
import { settingsFocusRing } from "@/components/main/settings-section";
import {
  DraftsList,
  dangerButton,
  plainButton,
} from "@/components/drafts-list";
import { deleteDrafts, useStorageUsage } from "@/hooks/use-storage-usage";

/**
 * Modal dialog to inspect and clean up all browser drafts.
 * Shared by the home page and the settings storage section.
 */
export function DraftsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useLocale();
  const { usage } = useStorageUsage();
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const drafts = usage?.drafts ?? null;
  const deletable = (drafts ?? []).filter((draft) => !draft.inUse);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmingAll(false);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const handleClose = () => {
    setConfirmingAll(false);
    onClose();
  };

  const removeAll = async () => {
    setBusy(true);
    try {
      await deleteDrafts(deletable.map((draft) => draft.id));
    } finally {
      setBusy(false);
      setConfirmingAll(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drafts-dialog-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-xl animate-in zoom-in-95 duration-150 dark:bg-[#18181b]"
      >
        <div className="flex items-center justify-between gap-4 border-b border-border/80 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="drafts-dialog-title"
              className="text-base font-semibold text-foreground"
            >
              {m.manage_drafts()}
            </h2>
            {usage && drafts && drafts.length > 0 && (
              <p className="mt-0.5 text-xs tabular-nums text-text-secondary">
                {m.drafts_usage({
                  count: drafts.length,
                  size: formatFileSize(usage.draftsSize),
                })}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={m.close()}
            className={cn(
              "rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-sidebar-hover hover:text-foreground",
              settingsFocusRing,
            )}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {confirmingAll && (
          <div
            role="alert"
            className="flex flex-col gap-3 border-b border-red-200/70 bg-red-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-red-500/20 dark:bg-red-500/10"
          >
            <p className="text-xs leading-relaxed text-red-700 dark:text-red-300">
              {m.confirm_delete_all_drafts()}
            </p>
            <div className="flex shrink-0 justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmingAll(false)}
                className={plainButton}
              >
                {m.cancel()}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void removeAll()}
                className={dangerButton}
              >
                {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                {m.delete()}
              </button>
            </div>
          </div>
        )}

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
          {!drafts || drafts.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-text-secondary">
              {m.no_drafts()}
            </p>
          ) : (
            <DraftsList drafts={drafts} showSize />
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border/80 bg-muted/30 px-5 py-3 dark:bg-white/[0.02]">
          {drafts && drafts.length > 0 ? (
            <button
              type="button"
              disabled={busy || deletable.length === 0 || confirmingAll}
              onClick={() => setConfirmingAll(true)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-500/10",
                settingsFocusRing,
              )}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {m.delete_all_drafts()}
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={handleClose}
            className={cn(
              "rounded-lg border border-border bg-white px-3.5 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-sidebar-hover dark:bg-white/10 dark:hover:bg-white/15",
              settingsFocusRing,
            )}
          >
            {m.close()}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
