import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { SettingsRow, settingsFocusRing } from "@/components/main/settings-section";

type State = "unknown" | "unsupported" | "off" | "asking" | "refused" | "on";

/**
 * Settings section: asks the browser to keep this site's data (drafts, font
 * files) when the disk runs low (navigator.storage.persist()). Asked only on
 * request: Chromium decides silently by how the site is used, while Firefox
 * shows a prompt.
 */
export function PersistentStorageSetting() {
  useLocale();
  const [state, setState] = useState<State>("unknown");

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      setState("unsupported");
      return;
    }
    void navigator.storage
      .persisted()
      .then((persisted) => setState(persisted ? "on" : "off"))
      .catch(() => setState("off"));
  }, []);

  if (state === "unsupported" || state === "unknown") return null;

  const request = async () => {
    setState("asking");
    try {
      setState((await navigator.storage.persist()) ? "on" : "refused");
    } catch {
      setState("refused");
    }
  };

  return (
    <SettingsRow
      title={m.persistent_storage()}
      description={m.persistent_storage_description()}
      inline
      control={
        state === "on" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-green-500/10 px-2.5 py-1 text-xs font-medium text-green-700 dark:text-green-400">
            <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            {m.persistent_storage_on()}
          </span>
        ) : (
          <button
            type="button"
            disabled={state === "asking"}
            onClick={() => void request()}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 py-1.5 text-sm font-medium shadow-xs transition-colors hover:bg-sidebar-hover disabled:opacity-60 dark:bg-input/30 dark:hover:bg-input/50",
              settingsFocusRing,
            )}
          >
            {state === "asking" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {m.request_persistent_storage()}
          </button>
        )
      }
    >
      {state === "refused" && (
        <p className="text-xs text-text-secondary">{m.persistent_storage_refused()}</p>
      )}
    </SettingsRow>
  );
}
