import { useEffect } from "react";
import { create } from "zustand";
import {
  baseLocale,
  isLocale,
  overwriteGetLocale,
  type Locale,
} from "@/paraglide/runtime.js";
import { useHasHydrated, useResolvedLanguage } from "@/store";

// The static HTML and the first hydration render both start in the base locale.
const useLocaleStore = create<Locale>(() => baseLocale);

if (typeof window !== "undefined") {
  overwriteGetLocale(useLocaleStore.getState);
}

// Run inside the route content. TanStack can finish hydrating the document
// shell before the lazy route that owns the localized markup.
export function useSyncLanguagePreference() {
  const hasHydrated = useHasHydrated();
  const language = useResolvedLanguage();

  useEffect(() => {
    if (!hasHydrated) return;

    const locale = isLocale(language) ? language : baseLocale;
    document.documentElement.lang = locale;
    useLocaleStore.setState(locale, true);
  }, [hasHydrated, language]);
}

// Subscribe React views while keeping their Paraglide message imports static.
export function useLocale() {
  return useLocaleStore();
}
