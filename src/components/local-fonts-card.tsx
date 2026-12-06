import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store";
import { settingsFocusRing } from "@/components/main/settings-section";
import {
  localFontsPermission,
  shouldOfferLocalFonts,
  snoozeLocalFontsOffer,
} from "@/utils/editor/local-fonts-prompt";

type Phase = "hidden" | "offer" | "asking" | "granted" | "denied";

/**
 * Offers device fonts before the browser's permission prompt, which appears
 * only after "Allow": an unexplained prompt tends to be blocked for good.
 * Shown while device fonts are wanted (on by default) and not yet granted;
 * "Not now" hides it for 30 days. `floating` is the editor's variant: there
 * the fonts apply from the next document opened.
 */
export function LocalFontsCard({
  floating = false,
  delay = 0,
}: {
  floating?: boolean;
  /** Wait before showing (ms), e.g. until the editor has loaded */
  delay?: number;
}) {
  useLocale();
  const wanted = useAppStore((state) => state.localFonts);
  const [phase, setPhase] = useState<Phase>("hidden");

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void shouldOfferLocalFonts(wanted).then((offer) => {
        if (!cancelled && offer) setPhase("offer");
      });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [wanted, delay]);

  // Leaves the result on screen for a moment
  useEffect(() => {
    if (phase !== "granted") return;
    const timer = setTimeout(() => setPhase("hidden"), floating ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [phase, floating]);

  if (phase === "hidden") return null;

  const allow = async () => {
    setPhase("asking");
    // Within the click: the browser shows its prompt only for a user gesture
    const { loadLocalFonts } = await import("@/utils/editor/local-fonts");
    const catalog = await loadLocalFonts({ prompt: true });
    const state = await localFontsPermission();
    setPhase(catalog || state === "granted" ? "granted" : state === "denied" ? "denied" : "offer");
  };

  const notNow = () => {
    snoozeLocalFontsOffer();
    setPhase("hidden");
  };

  const result = phase === "granted" || phase === "denied";

  return (
    <div
      role={result ? "status" : "region"}
      aria-label={m.local_fonts_card_title()}
      className={cn(
        "flex gap-3.5 rounded-2xl border p-4 animate-in fade-in duration-300",
        floating
          ? "fixed right-4 bottom-12 z-50 w-[22rem] max-w-[calc(100vw-2rem)] border-border bg-white shadow-xl slide-in-from-bottom-2 dark:border-white/10 dark:bg-[#1f1f1f]"
          : "border-primary/20 bg-primary/[0.04] slide-in-from-top-1 dark:border-primary/25 dark:bg-primary/[0.06]",
      )}
    >
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 font-serif text-lg text-primary"
      >
        {phase === "granted" ? <Check className="h-5 w-5" strokeWidth={2.5} /> : "Aa"}
      </span>

      <div className={cn("min-w-0 flex-1", !floating && "sm:flex sm:items-center sm:gap-6")}>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-semibold">
            {phase === "granted" ? m.local_fonts_enabled() : m.local_fonts_card_title()}
          </p>
          <p className="text-xs leading-relaxed text-text-secondary">
            {phase === "granted"
              ? floating
                ? m.reopen_to_apply()
                : m.local_fonts_card_body()
              : phase === "denied"
                ? m.local_fonts_permission_denied()
                : m.local_fonts_card_body()}
          </p>
        </div>

        {!result && (
          <div className="mt-3 flex shrink-0 items-center justify-end gap-2 sm:mt-0">
            <button
              type="button"
              onClick={notNow}
              disabled={phase === "asking"}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10",
                settingsFocusRing,
              )}
            >
              {m.later()}
            </button>
            <button
              type="button"
              onClick={() => void allow()}
              disabled={phase === "asking"}
              className={cn(
                "flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-primary/90 disabled:opacity-70",
                settingsFocusRing,
              )}
            >
              {phase === "asking" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {m.allow_local_fonts()}
            </button>
          </div>
        )}
      </div>

      {result && (
        <button
          type="button"
          onClick={() => setPhase("hidden")}
          aria-label={m.cancel()}
          className={cn(
            "-mt-1 -mr-1 h-7 w-7 shrink-0 rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10",
            settingsFocusRing,
          )}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
