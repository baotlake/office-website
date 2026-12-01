import { useAppStore } from "@/store";
import {
  Globe,
  Palette,
  Check,
  Puzzle,
  Star,
  Layers,
  ShieldOff,
  User,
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
import { OfficeTheme } from "@/utils/editor/types";
import { isDarkTheme } from "@/utils/utils";
import { usePageTitle } from "@/hooks/use-page-title";
import { LocalFontsSetting } from "@/components/main/local-fonts-setting";
import { AddedFontsSetting } from "@/components/main/added-fonts-setting";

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
  const { name, language, theme, plugins, setState } = useAppStore();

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
      id: "theme-night",
      label: m.modern_dark(),
      Illustration: Illustration.ModernDark,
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

  return (
    <div className="max-w-4xl mx-auto space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">{m.settings()}</h1>
        <p className="text-text-secondary">
          {m.settings_description()}
        </p>
      </div>

      <div className="space-y-8">
        {/* Profile Section */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <User className="w-5 h-5 text-primary" />
            <h2>{m.profile()}</h2>
          </div>
          <div>
            <Input
              id="user-name"
              type="text"
              value={name}
              onChange={(event) => setState({ name: event.target.value })}
              placeholder={m.name()}
              aria-label={m.name()}
              className="w-80"
            />
          </div>
        </section>

        {/* Language Section */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Globe className="w-5 h-5 text-primary" />
            <h2>{m.language()}</h2>
          </div>
          <Select
            value={language}
            onValueChange={(value) => setState({ language: value as Language })}
          >
            <SelectTrigger className="w-80">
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
        </section>

        {/* Theme Section */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Palette className="w-5 h-5 text-primary" />
            <h2>{m.editor_theme()}</h2>
          </div>
          <div className="grid grid-cols-2 min-[450px]:grid-cols-3 gap-3">
            {themes.map((t) => (
              <button
                key={t.id}
                onClick={() => handleThemeChange(t.id)}
                className={cn(
                  "flex flex-col gap-3 p-3 rounded-xl border transition-all text-left group",
                  theme === t.id
                    ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-md"
                    : "border-border hover:border-primary/30 hover:bg-sidebar-hover",
                )}
              >
                <div
                  className={cn(
                    "w-full aspect-5/3 rounded-lg border border-border/50 shadow-inner overflow-hidden flex items-center justify-center p-0 bg-secondary/10",
                  )}
                >
                  <div className="w-full h-full transition-transform duration-500 group-hover:scale-105">
                    <t.Illustration className="w-full h-full object-cover" />
                  </div>
                </div>
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                    {t.label}
                  </span>
                  {theme === t.id && (
                    <div className="w-5 h-5 bg-primary rounded-full flex items-center justify-center shadow-lg shadow-primary/20 shrink-0">
                      <Check className="w-3 h-3 text-white" strokeWidth={3} />
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Puzzle className="w-5 h-5 text-primary" />
            <h2>{m.plugins()}</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              { id: "featured", label: m.load_featured_plugins(), icon: Star },
              { id: "all", label: m.load_all_plugins(), icon: Layers },
              { id: "none", label: m.disable_plugins(), icon: ShieldOff },
            ].map((mode) => (
              <button
                key={mode.id}
                onClick={() => setState({ plugins: mode.id as any })}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-xl border transition-all text-left group relative",
                  plugins === mode.id
                    ? "border-primary bg-primary/5 ring-1 ring-primary/15 shadow-sm"
                    : "border-border hover:border-primary/20 hover:bg-sidebar-hover",
                )}
              >
                <div
                  className={cn(
                    "w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0",
                    plugins === mode.id
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-text-secondary group-hover:bg-primary/10 group-hover:text-primary",
                  )}
                >
                  <mode.icon className="w-[18px] h-[18px]" />
                </div>
                <div className="flex-1 flex items-center justify-between min-w-0 pr-1">
                  <span className="text-xs font-bold leading-none truncate pr-2">
                    {mode.label}
                  </span>
                  {plugins === mode.id && (
                    <Check
                      className="w-3.5 h-3.5 text-primary shrink-0"
                      strokeWidth={3}
                    />
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>

        <LocalFontsSetting />

        <AddedFontsSetting />
      </div>

      <div className="p-6 bg-yellow-50/50 dark:bg-yellow-900/10 border border-yellow-100 dark:border-yellow-900/30 rounded-2xl">
        <p className="text-sm text-yellow-800 dark:text-yellow-200/80 leading-relaxed">
          {m.settings_editor_note()}
        </p>
      </div>
    </div>
  );
}
