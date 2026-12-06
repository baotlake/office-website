import { useState } from "react";
import { Loader2 } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatFileSize } from "@/utils/recent-files";
import {
  SettingsRow,
  settingsFocusRing,
} from "@/components/main/settings-section";
import { DraftsDialog } from "@/components/drafts-dialog";
import { useStorageUsage } from "@/hooks/use-storage-usage";

/**
 * Settings section: storage breakdown (drafts + added font files) with a
 * modal dialog to inspect and delete individual or all drafts.
 */
export function DraftsSetting() {
  useLocale();
  const { usage } = useStorageUsage();
  const [open, setOpen] = useState(false);

  const drafts = usage?.drafts ?? null;
  const draftsPct =
    usage && usage.total > 0
      ? Math.round((usage.draftsSize / usage.total) * 100)
      : 0;
  const fontsPct = usage && usage.total > 0 ? 100 - draftsPct : 0;

  return (
    <>
      <SettingsRow
        title={m.drafts()}
        description={m.drafts_description()}
        control={
          drafts && drafts.length > 0 ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={cn(
                "flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-3.5 py-2 text-sm font-medium shadow-xs transition-colors hover:bg-sidebar-hover sm:w-auto dark:bg-input/30 dark:hover:bg-input/50",
                settingsFocusRing,
              )}
            >
              {m.manage_drafts()}
            </button>
          ) : null
        }
      >
        {usage === null ? (
          <div className="flex justify-center py-2">
            <Loader2 className="h-4 w-4 animate-spin text-text-secondary" />
          </div>
        ) : usage.total === 0 ? (
          <p className="text-xs text-text-secondary">{m.no_drafts()}</p>
        ) : (
          <div className="space-y-3 rounded-xl border border-border bg-white p-4 shadow-xs dark:bg-white/[0.02]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-text-secondary">
                {m.settings_storage()}
              </span>
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {formatFileSize(usage.total)}
              </span>
            </div>

            <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted dark:bg-white/10">
              {usage.draftsSize > 0 && (
                <div
                  className="h-full rounded-full bg-slate-500/80 transition-all dark:bg-zinc-400"
                  style={{ width: `${Math.max(draftsPct, 4)}%` }}
                />
              )}
              {usage.fontsSize > 0 && (
                <div
                  className="h-full rounded-full bg-slate-300 transition-all dark:bg-zinc-600"
                  style={{ width: `${Math.max(fontsPct, 4)}%` }}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-slate-500/80 dark:bg-zinc-400" />
                <span className="text-text-secondary">{m.drafts()}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {usage.drafts.length > 0
                    ? m.drafts_usage({
                        count: usage.drafts.length,
                        size: formatFileSize(usage.draftsSize),
                      })
                    : "0"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-zinc-600" />
                <span className="text-text-secondary">{m.font_files()}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {usage.fontFiles > 0
                    ? `${usage.fontFiles} · ${formatFileSize(usage.fontsSize)}`
                    : "0"}
                </span>
              </div>
            </div>
          </div>
        )}
      </SettingsRow>

      <DraftsDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
