import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useAppStore } from "@/store";
import {
  Check,
  Star,
  Layers,
  ShieldOff,
  Info,
  SlidersHorizontal,
  SquarePen,
  Type,
  HardDrive,
  type LucideIcon,
} from "lucide-react";
import * as Illustration from "@/components/svg";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { languages, LocaleName, LocaleExtend, Language } from "@ziziyi/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import type { OfficeTheme, PluginMode } from "@/utils/editor/types";
import { DEFAULT_EDITOR_VERSION, getEditorVersion, listEditorVersions } from "@/utils/editor/versions";
import { isDarkTheme } from "@/utils/utils";
import { usePageTitle } from "@/hooks/use-page-title";
import { LocalFontsSetting } from "@/components/main/local-fonts-setting";
import { AddedFontsSetting } from "@/components/main/added-fonts-setting";
import { FontLibrarySetting } from "@/components/main/font-library-setting";
import { DraftsSetting } from "@/components/main/drafts-setting";
import { PersistentStorageSetting } from "@/components/main/persistent-storage-setting";
import {
  SettingsGroup,
  SettingsRow,
  settingsFocusRing,
} from "@/components/main/settings-section";

// Get display name for a language code
function getLanguageLabel(code: Language): string {
  if (code === LocaleExtend.Auto) {
    return "Auto (Detect browser language)";
  }
  return LocaleName[code as keyof typeof LocaleName] || code;
}

// Sort languages: Auto first, then alphabetically by display name
const sortedLanguages = [
  LocaleExtend.Auto,
  ...languages
    .filter((code) => code !== LocaleExtend.Auto)
    .sort((a, b) => getLanguageLabel(a).localeCompare(getLanguageLabel(b))),
];

export function SettingsView() {
  useLocale();
  usePageTitle(m.settings_page_title());
  const { name, language, theme, plugins, editorVersion, setState } = useAppStore();
  const editorVersions = listEditorVersions();
  const hash = useRouterState({ select: (state) => state.location.hash });

  // Links such as the sidebar's storage indicator point at a group
  // (its content may still be loading: align again while the page grows,
  // until the user scrolls)
  useEffect(() => {
    const target = hash ? document.getElementById(hash) : null;
    if (!target) return;
    const align = () => target.scrollIntoView({ block: "start" });
    align();
    const observer = new ResizeObserver(align);
    observer.observe(target);
    const stop = () => observer.disconnect();
    const timer = setTimeout(stop, 1500);
    window.addEventListener("wheel", stop, { once: true, passive: true });
    window.addEventListener("touchstart", stop, { once: true, passive: true });
    return () => {
      stop();
      clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [hash]);

  const themes: {
    id: OfficeTheme;
    label: string;
    Illustration: React.ComponentType<any>;
  }[] = [
    {
      id: "theme-white",
      label: m.modern_light(),
      Illustration: Illustration.ModernLight,
    },
    {
      id: "theme-night",
      label: m.modern_dark(),
      Illustration: Illustration.ModernDark,
    },
    {
      id: "theme-light",
      label: m.light(),
      Illustration: Illustration.Light,
    },
    {
      id: "theme-classic-light",
      label: m.classic_light(),
      Illustration: Illustration.ClassicLight,
    },
    {
      id: "theme-dark",
      label: m.dark(),
      Illustration: Illustration.Dark,
    },
    {
      id: "theme-contrast-dark",
      label: m.high_contrast(),
      Illustration: Illustration.ContrastDark,
    },
  ];

  const handleThemeChange = (newTheme: OfficeTheme) => {
    if (typeof window !== "undefined") {
      localStorage.removeItem("ui-theme");
      localStorage.removeItem("ui-theme-id");

      const themeValue = isDarkTheme(newTheme) ? "dark" : "light";
      document.cookie = `theme=${themeValue}; path=/`;
    }
    setState({ theme: newTheme });
  };

  const pluginModes: { id: PluginMode; label: string; icon: LucideIcon }[] = [
    { id: "featured", label: m.load_featured_plugins(), icon: Star },
    { id: "all", label: m.load_all_plugins(), icon: Layers },
    { id: "none", label: m.disable_plugins(), icon: ShieldOff },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="space-y-2 px-1">
        <h1 className="text-3xl font-bold tracking-tight">{m.settings()}</h1>
        <p className="text-text-secondary">{m.settings_description()}</p>
      </header>

      <SettingsGroup title={m.settings_general()} icon={SlidersHorizontal}>
        <SettingsRow
          title={m.language()}
          control={
            <Select
              value={language}
              onValueChange={(value) => setState({ language: value as Language })}
            >
              <SelectTrigger
                className="w-full bg-white sm:w-64 dark:bg-input/30"
                aria-label={m.language()}
              >
                <SelectValue placeholder={m.select_language()}>
                  {getLanguageLabel(language)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {sortedLanguages.map((code) => (
                  <SelectItem
                    key={code}
                    value={code}
                    textValue={`${code} ${getLanguageLabel(code)}`}
                  >
                    <span className="flex flex-col">
                      <span className="font-semibold">
                        {getLanguageLabel(code)}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {code === LocaleExtend.Auto ? "auto" : code}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />

        <SettingsRow title={m.editor_theme()}>
          <div
            role="radiogroup"
            aria-label={m.editor_theme()}
            className="grid grid-cols-3 gap-x-3 gap-y-4 pt-1 sm:grid-cols-6"
          >
            {themes.map((t) => {
              const selected = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleThemeChange(t.id)}
                  className={cn(
                    "group flex flex-col items-center gap-1.5 rounded-lg text-center",
                    settingsFocusRing,
                  )}
                >
                  <div
                    className={cn(
                      "relative w-full aspect-5/3 overflow-hidden rounded-lg border bg-white transition-all dark:bg-white/5",
                      selected
                        ? "border-primary ring-2 ring-primary/25 shadow-sm"
                        : "border-border shadow-xs group-hover:border-primary/40",
                    )}
                  >
                    <t.Illustration className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    {selected && (
                      <span className="absolute right-1.5 bottom-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary shadow-sm">
                        <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-xs leading-snug transition-colors",
                      selected
                        ? "font-medium text-foreground"
                        : "text-text-secondary group-hover:text-foreground",
                    )}
                  >
                    {t.label}
                  </span>
                </button>
              );
            })}
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m.settings_editor()} icon={SquarePen}>
        {editorVersions.length > 1 && (
          <SettingsRow
            title={m.editor_version()}
            description={m.editor_version_description()}
            control={
              <Select
                value={getEditorVersion(editorVersion || DEFAULT_EDITOR_VERSION).id}
                // The default is stored as "": new documents follow it if it changes
                onValueChange={(id) => setState({ editorVersion: id === DEFAULT_EDITOR_VERSION ? "" : id })}
              >
                <SelectTrigger
                  className="w-full bg-white sm:w-64 dark:bg-input/30"
                  aria-label={m.editor_version()}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {editorVersions.map((version) => (
                    <SelectItem key={version.id} value={version.id}>
                      {version.id === DEFAULT_EDITOR_VERSION
                        ? m.editor_version_default({ version: `ONLYOFFICE ${version.id}` })
                        : `ONLYOFFICE ${version.id}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
          />
        )}

        <SettingsRow
          title={m.plugins()}
          description={m.plugins_description()}
          control={
            <Select
              value={plugins}
              onValueChange={(value) => setState({ plugins: value as PluginMode })}
            >
              <SelectTrigger
                className="w-full bg-white sm:w-64 dark:bg-input/30"
                aria-label={m.plugins()}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pluginModes.map((mode) => (
                  <SelectItem key={mode.id} value={mode.id}>
                    <span className="flex items-center gap-2">
                      <mode.icon className="h-4 w-4 text-text-secondary" />
                      {mode.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />

        <SettingsRow
          title={m.author_name()}
          description={m.author_name_description()}
          control={
            <Input
              id="user-name"
              type="text"
              value={name}
              onChange={(event) => setState({ name: event.target.value })}
              onBlur={() => setState({ name: name.trim() })}
              placeholder={m.default_author_name()}
              aria-label={m.author_name()}
              maxLength={64}
              className="w-full bg-white sm:w-64 dark:bg-input/30"
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title={m.settings_fonts()} icon={Type}>
        <LocalFontsSetting />
        <FontLibrarySetting />
        <AddedFontsSetting />
      </SettingsGroup>

      <SettingsGroup id="storage" title={m.settings_storage()} icon={HardDrive}>
        <DraftsSetting />
        <PersistentStorageSetting />
      </SettingsGroup>

      <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-text-secondary">
        <Info className="mt-px h-3.5 w-3.5 shrink-0" />
        {m.settings_editor_note()}
      </p>
    </div>
  );
}
