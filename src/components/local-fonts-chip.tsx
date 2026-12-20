import { useEffect, useState } from "react";
import { ArrowUpLeft, Check } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store";
import { settingsFocusRing } from "@/components/main/settings-section";
import {
  localFontsPermission,
  localFontsSupported,
  watchLocalFontsPermission,
} from "@/utils/editor/local-fonts-prompt";

type Phase = "hidden" | "offer" | "asking" | "granted";

/**
 * Offers device fonts in the home pages' header, next to the logo: a line
 * and an "Allow" that asks the browser, whose prompt opens just above at the
 * top left (Chrome and Edge anchor it to the address bar's site icon). Stays
 * while device fonts are wanted (on by default) and the browser hasn't been
 * answered: nothing to dismiss. Denied: hidden (the settings explain).
 */
export function LocalFontsChip() {
  useLocale();
  const wanted = useAppStore((state) => state.localFonts);
  const [phase, setPhase] = useState<Phase>("hidden");

  useEffect(() => {
    if (!wanted || !localFontsSupported()) {
      setPhase("hidden");
      return;
    }
    let cancelled = false;
    void localFontsPermission().then((state) => {
      if (!cancelled) setPhase(state === "prompt" ? "offer" : "hidden");
    });
    // Follows the browser's answer itself: reading the fonts afterwards may
    // take a while (or hang), and the answer may come from elsewhere
    // (settings, another tab)
    const stop = watchLocalFontsPermission((state) => {
      if (state === "prompt") return;
      setPhase((phase) =>
        phase === "asking" && state === "granted" ? "granted" : phase === "granted" ? phase : "hidden",
      );
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [wanted]);

  // Leaves the result on screen for a moment
  useEffect(() => {
    if (phase !== "granted") return;
    const timer = setTimeout(() => setPhase("hidden"), 4000);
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
      phase !== "asking" ? phase : state === "granted" ? "granted" : state === "denied" ? "hidden" : "offer",
    );
  };

  return (
    <div
      role={phase === "offer" ? "region" : "status"}
      aria-label={m.local_fonts_card_title()}
      title={phase === "offer" ? m.local_fonts_card_body() : undefined}
      className="hidden h-[38px] items-center gap-2 rounded-full border border-border/80 bg-white/80 py-1 pr-1 pl-1.5 text-xs shadow-xs animate-in fade-in duration-300 lg:inline-flex dark:bg-white/[0.04]"
    >
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 font-serif text-[11px] text-primary"
      >
        {phase === "granted" ? (
          <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
        ) : phase === "asking" ? (
          <ArrowUpLeft className="h-3.5 w-3.5 animate-pulse" strokeWidth={2.5} />
        ) : (
          "Aa"
        )}
      </span>
      <span className={cn("text-text-secondary", phase !== "offer" && "pr-2")}>
        {phase === "granted"
          ? m.local_fonts_enabled()
          : phase === "asking"
            ? m.local_fonts_asking()
            : m.local_fonts_card_title()}
      </span>
      {phase === "offer" && (
        <button
          type="button"
          onClick={() => void allow()}
          className={cn(
            "rounded-full bg-primary px-3 py-1 font-medium text-white transition-colors hover:bg-primary/90",
            settingsFocusRing,
          )}
        >
          {m.allow_local_fonts()}
        </button>
      )}
    </div>
  );
}
