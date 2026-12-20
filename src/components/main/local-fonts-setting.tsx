import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, Search, X } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store";
import {
  SettingsRow,
  Switch,
  fontPreviewGlyph,
  settingsFocusRing,
} from "@/components/main/settings-section";
import {
  loadLocalFonts,
  localFontsPermission,
  localFontsSupported,
  watchLocalFontsPermission,
  type LocalFontFamily,
} from "@/utils/editor/local-fonts";

function extractDeviceFamilies(
  families: LocalFontFamily[] | undefined,
): LocalFontFamily[] {
  return (families ?? [])
    .filter((family) => !family.added)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Settings section: let the editor use fonts installed on this device. On by
 * default; the browser asks for permission when the user allows it here or
 * in LocalFontsChip (home pages' header) and LocalFontsCard (editor).
 */
export function LocalFontsSetting() {
  useLocale();
  const enabled = useAppStore((state) => state.localFonts);
  const setState = useAppStore((state) => state.setState);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<string>("prompt");
  const [families, setFamilies] = useState<LocalFontFamily[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    const isSupported = localFontsSupported();
    setSupported(isSupported);
    if (!isSupported) return;

    void localFontsPermission().then(async (state) => {
      if (cancelled) return;
      setPermission(state);
      if (enabled && state === "granted") {
        const catalog = await loadLocalFonts({ prompt: false });
        if (!cancelled && catalog) {
          setFamilies(extractDeviceFamilies(catalog.families));
        }
      }
    });

    // The permission can change outside this switch: LocalFontsChip asks
    // for it, and the user can change it in the browser's site settings.
    const unwatch = watchLocalFontsPermission((state) => {
      if (cancelled) return;
      setPermission(state);
      if (enabled && state === "granted") {
        void loadLocalFonts({ prompt: false }).then((catalog) => {
          if (!cancelled && catalog) setFamilies(extractDeviceFamilies(catalog.families));
        });
      }
    });

    return () => {
      cancelled = true;
      unwatch();
    };
  }, [enabled]);

  const enable = async () => {
    setBusy(true);
    try {
      const catalog = await loadLocalFonts({ prompt: true });
      const state = await localFontsPermission();
      setPermission(state);
      if (catalog) {
        setFamilies(extractDeviceFamilies(catalog.families));
        setState({ localFonts: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const active = enabled && permission === "granted";

  const toggle = (on: boolean) => {
    setChanged(true);
    if (on) {
      void enable();
    } else {
      setExpanded(false);
      setQuery("");
      setState({ localFonts: false });
    }
  };

  const filtered = useMemo(() => {
    if (!families) return [];
    const q = query.trim().toLowerCase();
    if (!q) return families;
    return families.filter(
      (family) =>
        family.name.toLowerCase().includes(q) ||
        family.aliases.some((alias) => alias.toLowerCase().includes(q)),
    );
  }, [families, query]);

  const notes = [
    permission === "denied" && m.local_fonts_permission_denied(),
    changed && !busy && permission !== "denied" && m.reopen_to_apply(),
  ].filter(Boolean);

  const count = families?.length ?? 0;

  return (
    <SettingsRow
      title={m.local_fonts()}
      description={
        supported ? m.local_fonts_description() : m.local_fonts_unsupported()
      }
      inline
      control={
        <div className="flex items-center gap-2">
          {busy && (
            <Loader2 className="h-4 w-4 animate-spin text-text-secondary" />
          )}
          <Switch
            checked={active}
            disabled={!supported || busy}
            onCheckedChange={toggle}
            label={m.use_local_fonts()}
          />
        </div>
      }
    >
      {((active && count > 0) || notes.length > 0) && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {active && count > 0 && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((prev) => !prev)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-xs font-medium text-text-secondary shadow-xs transition-colors hover:text-foreground dark:bg-white/[0.04]",
                  settingsFocusRing,
                )}
              >
                <span>{m.local_fonts_count({ count })}</span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-200",
                    expanded && "rotate-180",
                  )}
                />
              </button>
            )}
            {notes.length > 0 && (
              <p className="text-xs text-text-secondary">{notes.join(" ")}</p>
            )}
          </div>

          {active && expanded && count > 0 && (
            <div className="overflow-hidden rounded-xl border border-border bg-white shadow-xs dark:bg-white/[0.02]">
              <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={m.search_fonts()}
                  aria-label={m.search_fonts()}
                  className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label={m.clear_all_filters()}
                    className="rounded p-0.5 text-text-secondary transition-colors hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {filtered.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-text-secondary">
                  {m.no_matching_fonts()}
                </p>
              ) : (
                <ul className="custom-scrollbar grid max-h-56 grid-cols-1 gap-x-3 gap-y-0.5 overflow-y-auto p-2 sm:grid-cols-2">
                  {filtered.map((family) => {
                    const alias = family.aliases[0];
                    return (
                      <li
                        key={family.name}
                        style={{
                          contentVisibility: "auto",
                          containIntrinsicSize: "0 32px",
                        }}
                        className="flex items-center gap-2.5 rounded-md px-2 py-1 text-xs transition-colors hover:bg-sidebar-hover/60"
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            fontFamily: `${JSON.stringify(family.name)}, sans-serif`,
                          }}
                          className="flex h-6 w-7 shrink-0 items-center justify-center overflow-hidden rounded bg-muted/70 text-[13px] leading-none text-foreground dark:bg-white/[0.06]"
                        >
                          {fontPreviewGlyph([family.name, ...family.aliases])}
                        </span>
                        <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                          <span className="truncate font-medium text-foreground">
                            {alias ?? family.name}
                          </span>
                          {alias && (
                            <span className="shrink-0 truncate text-[11px] text-text-secondary">
                              {family.name}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </SettingsRow>
  );
}
