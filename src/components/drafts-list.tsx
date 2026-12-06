import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Loader2, Trash2 } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/utils/recent-files";
import type { DraftSummary } from "@/utils/editor/drafts";
import { getDocConfig } from "@/lib/document-types";
import { DocumentIcon } from "@/components/document-icon";
import { settingsFocusRing } from "@/components/main/settings-section";
import { deleteDrafts } from "@/hooks/use-storage-usage";

export function formatAgo(timestamp: number) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const seconds = Math.round((timestamp - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size)
      return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, "minute");
}

export const dangerButton = cn(
  "inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60",
  settingsFocusRing,
);
export const plainButton = cn(
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10",
  settingsFocusRing,
);

/** The draft's picture (first page), or its type icon when it has none. */
function DraftPreview({ draft }: { draft: DraftSummary }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!draft.thumbnail) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(draft.thumbnail);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [draft.thumbnail]);

  if (!url) {
    return (
      <DocumentIcon
        type={draft.fileType}
        size="md"
        className="transition-transform duration-300 group-hover:scale-105"
      />
    );
  }
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className="h-full w-full bg-white object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

/** Edits not saved to a file: such a draft is never cleaned up automatically. */
function UnsavedMark() {
  return (
    <span title={m.unsaved_hint()} className="inline-flex shrink-0 items-center gap-1 text-amber-700 dark:text-amber-400">
      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
      {m.unsaved()}
    </span>
  );
}

function InUseBadge() {
  return (
    <span
      title={m.draft_open_elsewhere()}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-green-500/15 px-1.5 py-0.5 text-[10px] font-medium text-green-700 backdrop-blur-xs dark:text-green-400"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-green-500" />
      {m.draft_in_use()}
    </span>
  );
}

/**
 * Drafts with "continue editing" and delete (confirmed inline: the edits
 * may not have been downloaded). Supports 6-column thumbnail cards ("grid",
 * matching home's Recommended Templates) and a vertical list ("list", dialog).
 */
export function DraftsList({
  drafts,
  showSize = false,
  layout = "list",
  className,
}: {
  drafts: DraftSummary[];
  /** Show each draft's size (settings) */
  showSize?: boolean;
  layout?: "list" | "grid";
  className?: string;
}) {
  useLocale();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await deleteDrafts([id]);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  if (layout === "grid") {
    return (
      <ul
        className={cn(
          "grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6",
          className,
        )}
      >
        {drafts.map((draft) => {
          const title = draft.title || m.document();
          const askingToDelete = confirming === draft.id;
          const doc = getDocConfig(draft.fileType);
          const meta = [
            showSize && formatFileSize(draft.size),
            formatAgo(draft.updatedAt),
          ]
            .filter(Boolean)
            .join(" · ");

          return (
            <li key={draft.id} className="group flex flex-col gap-2">
              <div
                className={cn(
                  "relative aspect-16/10 w-full overflow-hidden rounded-xl border transition-all",
                  askingToDelete
                    ? "border-red-200 bg-red-50/80 dark:border-red-500/30 dark:bg-red-500/10"
                    : "border-border/80 bg-muted/40 shadow-xs group-hover:border-primary/40 group-hover:bg-white group-hover:shadow-sm dark:bg-white/[0.03] dark:group-hover:bg-white/[0.06]",
                )}
              >
                {askingToDelete ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 p-2 text-center">
                    <p className="text-[11px] font-medium text-red-700 dark:text-red-300">
                      {m.delete_draft()}?
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className={cn(plainButton, "px-2 py-1 text-[11px]")}
                      >
                        {m.cancel()}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void remove(draft.id)}
                        className={cn(dangerButton, "px-2 py-1 text-[11px]")}
                      >
                        {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                        {m.delete()}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <Link
                      to="/editor"
                      search={{ draft: draft.id }}
                      tabIndex={-1}
                      className="flex h-full w-full items-center justify-center"
                    >
                      <DraftPreview draft={draft} />
                    </Link>

                    <div className="pointer-events-none absolute top-2 right-2 z-10 flex items-center gap-1">
                      {draft.inUse ? (
                        <InUseBadge />
                      ) : (
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                            doc.color,
                            doc.lightBgColor,
                            "dark:bg-zinc-900/80 dark:text-white",
                          )}
                        >
                          {draft.fileType}
                        </span>
                      )}
                    </div>

                    {!draft.inUse && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirming(draft.id)}
                        title={m.delete_draft()}
                        aria-label={m.delete_draft()}
                        className={cn(
                          "absolute right-1.5 bottom-1.5 z-10 rounded-lg bg-white/90 p-1 text-text-secondary opacity-100 shadow-xs transition-all hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:bg-zinc-900/90 dark:hover:bg-red-900/40",
                          settingsFocusRing,
                        )}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )}
              </div>

              <Link
                to="/editor"
                search={{ draft: draft.id }}
                className={cn("min-w-0 rounded-md px-0.5", settingsFocusRing)}
              >
                <p className="truncate text-xs font-medium transition-colors group-hover:text-primary">
                  {title}
                </p>
                <p className="flex items-center gap-1.5 truncate text-[11px] tabular-nums text-text-secondary">
                  {draft.unsaved && <UnsavedMark />}
                  <span className="truncate">{meta}</span>
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <ul className={cn("divide-y divide-border/70", className)}>
      {drafts.map((draft) => {
        const title = draft.title || m.document();
        const askingToDelete = confirming === draft.id;
        const details = [
          showSize && formatFileSize(draft.size),
          formatAgo(draft.updatedAt),
        ].filter(Boolean);
        return (
          <li
            key={draft.id}
            className={cn(
              "group flex items-center gap-3.5 px-4 py-3 transition-colors",
              askingToDelete
                ? "bg-red-50/70 dark:bg-red-500/5"
                : "hover:bg-sidebar-hover/60",
            )}
          >
            <DocumentIcon type={draft.fileType} size="sm" />
            {askingToDelete ? (
              <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-red-700 dark:text-red-300">
                    {title}
                  </p>
                  <p className="text-xs text-red-700/80 dark:text-red-300/80">
                    {m.confirm_delete_draft()}
                  </p>
                </div>
                <div className="flex shrink-0 items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirming(null)}
                    className={plainButton}
                  >
                    {m.cancel()}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(draft.id)}
                    className={dangerButton}
                  >
                    {busy && <Loader2 className="h-3 w-3 animate-spin" />}
                    {m.delete()}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <Link
                  to="/editor"
                  search={{ draft: draft.id }}
                  className={cn("min-w-0 flex-1 rounded-md", settingsFocusRing)}
                >
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">{title}</p>
                    {draft.inUse && <InUseBadge />}
                  </div>
                  <p className="flex items-center gap-1.5 truncate text-xs tabular-nums text-text-secondary">
                    {draft.unsaved && <UnsavedMark />}
                    <span className="truncate">{details.join(" · ")}</span>
                  </p>
                </Link>
                <Link
                  to="/editor"
                  search={{ draft: draft.id }}
                  tabIndex={-1}
                  className="hidden items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100 sm:flex"
                >
                  {m.continue_editing()}
                  <ArrowRight className="h-3 w-3" />
                </Link>
                <button
                  type="button"
                  disabled={busy || draft.inUse}
                  onClick={() => setConfirming(draft.id)}
                  title={
                    draft.inUse ? m.draft_open_elsewhere() : m.delete_draft()
                  }
                  aria-label={m.delete_draft()}
                  className={cn(
                    "rounded-lg p-1.5 text-text-secondary opacity-100 transition-all hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-0 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:bg-red-900/20",
                    settingsFocusRing,
                  )}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
