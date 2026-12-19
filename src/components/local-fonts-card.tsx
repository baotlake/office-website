import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpLeft, Check, X } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store";
import { settingsFocusRing } from "@/components/main/settings-section";
import {
  localFontsPermission,
  shouldOfferLocalFonts,
  snoozeLocalFontsOffer,
  watchLocalFontsPermission,
} from "@/utils/editor/local-fonts-prompt";

type Phase = "hidden" | "offer" | "asking" | "granted" | "denied";

/**
 * Offers device fonts before the browser's permission prompt, which appears
 * only after "Allow": an unexplained prompt tends to be blocked for good.
 * Shown while device fonts are wanted (on by default) and not yet granted;
 * "Later" hides it for 30 days. While the browser asks, the card shrinks to a
 * line pointing at its prompt. The editor's (the home pages have
 * LocalFontsChip in their header): floating at the bottom right; the fonts
 * apply from the next document opened.
 */
export function LocalFontsCard({
  delay = 0,
}: {
  /** Wait before showing (ms), e.g. until the page or the editor has loaded */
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

  // Follows the browser's answer itself: reading the fonts afterwards may
  // take a while (or hang)
  useEffect(
    () =>
      watchLocalFontsPermission((state) => {
        if (state === "prompt") return;
        setPhase((phase) =>
          phase === "asking" ? (state === "granted" ? "granted" : "denied") : phase === "offer" ? "hidden" : phase,
        );
      }),
    [],
  );

  // Leaves the result on screen for a moment
  useEffect(() => {
    if (phase !== "granted") return;
    const timer = setTimeout(() => setPhase("hidden"), 6000);
    return () => clearTimeout(timer);
  }, [phase]);

  if (phase === "hidden") return null;

  const allow = async () => {
    setPhase("asking");
    try {
      // Within the click: the browser shows its prompt only for a user gesture
      const { loadLocalFonts } = await import("@/utils/editor/local-fonts");
      await loadLocalFonts({ prompt: true });
    } catch (error) {
      console.warn("[local-fonts] asking failed:", error);
    }
    const state = await localFontsPermission();
    // Unless the permission watcher has moved on already
    setPhase((phase) =>
      phase !== "asking" ? phase : state === "granted" ? "granted" : state === "denied" ? "denied" : "offer",
    );
  };

  const notNow = () => {
    snoozeLocalFontsOffer();
    setPhase("hidden");
  };

  const result = phase === "granted" || phase === "denied";
  // In <body>: a transformed ancestor would make `fixed` relative to it
  const float = (card: React.ReactNode) => createPortal(card, document.body);
  const frame =
    "fixed right-4 bottom-12 z-50 w-[22rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-white shadow-xl animate-in fade-in slide-in-from-bottom-2 duration-300 dark:border-white/10 dark:bg-[#1f1f1f]";

  // The browser's prompt is open at the top left: point at it
  if (phase === "asking") {
    return float(
      <div role="status" className={cn(frame, "flex items-start gap-2.5 px-4 py-3")}>
        <ArrowUpLeft aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 animate-pulse text-primary" strokeWidth={2.5} />
        <p className="text-xs leading-relaxed text-text-secondary">{m.local_fonts_asking()}</p>
      </div>,
    );
  }

  return float(
    <div role={result ? "status" : "region"} aria-label={m.local_fonts_card_title()} className={cn(frame, "flex gap-3.5 p-4")}>
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 font-serif text-lg text-primary"
      >
        {phase === "granted" ? <Check className="h-5 w-5" strokeWidth={2.5} /> : "Aa"}
      </span>
      <div className="min-w-0 flex-1">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold">
            {phase === "granted" ? m.local_fonts_enabled() : m.local_fonts_card_title()}
          </p>
          <p className="text-xs leading-relaxed text-text-secondary">
            {phase === "granted"
              ? m.reopen_to_apply()
              : phase === "denied"
                ? m.local_fonts_permission_denied()
                : m.local_fonts_card_body()}
          </p>
        </div>
        {!result && (
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={notNow}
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
              className={cn(
                "rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-primary/90",
                settingsFocusRing,
              )}
            >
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
    </div>,
  );
}
