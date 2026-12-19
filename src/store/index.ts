import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useSyncExternalStore } from "react";
import {
  Language,
  Locale,
  LocaleExtend,
  standardizeLocale,
} from "@ziziyi/utils";
import { type OfficeTheme, type PluginMode } from "@/utils/editor/types";

/**
 * Resolves the language setting to an actual locale code.
 * If the language is set to "auto", it detects the browser's preferred language.
 */
function resolveLanguage(language: Language): Locale {
  if (language === LocaleExtend.Auto) {
    const browserLang =
      typeof navigator !== "undefined"
        ? navigator.language || (navigator as any).userLanguage
        : "en";
    return standardizeLocale(browserLang || "en");
  }
  return language as Locale;
}

interface AppState {
  // Settings State
  name: string;
  language: Language;
  theme: OfficeTheme;
  plugins: PluginMode;
  /** Use fonts installed on this device in the editor (Local Font Access API). */
  localFonts: boolean;
  /** Editor version id for new documents (versions.ts); empty for the default. */
  editorVersion: string;

  // Actions
  setState: (
    state: Partial<Pick<AppState, "name" | "language" | "theme" | "plugins" | "localFonts" | "editorVersion">>,
  ) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      // Settings Initial State
      // Empty means "use the localized default author name" (m.default_author_name).
      name: "",
      language: LocaleExtend.Auto,
      theme: "theme-white",
      plugins: "featured",
      // On unless the user turns it off; the browser still asks for permission.
      localFonts: true,
      editorVersion: "",

      // Settings Actions
      setState: (newState) => set((state) => ({ ...state, ...newState })),
    }),
    {
      name: "office-state",
      version: 2,
      migrate: (persisted, version) => {
        const state = persisted as Partial<AppState>;
        // v0 stored the placeholder "Me" as the name; treat it as unset.
        if (version < 1 && state?.name === "Me") state.name = "";
        // v2 turns device fonts on by default (v1 had them off unless chosen).
        if (version < 2 && state) state.localFonts = true;
        return state as AppState;
      },
      // Persist user preferences only.
      partialize: (state) => ({
        name: state.name,
        language: state.language,
        theme: state.theme,
        plugins: state.plugins,
        localFonts: state.localFonts,
        editorVersion: state.editorVersion,
      }),
    },
  ),
);

/**
 * Hook to check if persist rehydration has completed.
 * Returns false during SSR and before localStorage state is loaded,
 * then true once the persisted state has been applied.
 */
export function useHasHydrated(): boolean {
  return useSyncExternalStore(
    (callback) => {
      const unsub = useAppStore.persist.onFinishHydration(callback);
      return unsub;
    },
    () => useAppStore.persist.hasHydrated(),
    () => false, // SSR: always false
  );
}

/**
 * Hook to get the resolved language (reactive).
 * When language setting is "auto", returns the detected browser language.
 * Re-renders automatically when language setting changes.
 */
export function useResolvedLanguage(): Locale {
  return useAppStore((state) => resolveLanguage(state.language));
}
