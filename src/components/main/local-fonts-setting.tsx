import { useEffect, useState } from "react";
import { Type, Check } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { useAppStore } from "@/store";
import { cn } from "@/lib/utils";
import {
  loadLocalFonts,
  localFontsPermission,
  localFontsSupported,
} from "@/utils/editor/local-fonts";

/**
 * Settings section: let the editor use fonts installed on this device.
 * Reading them needs a click (browser permission prompt) the first time.
 */
export function LocalFontsSetting() {
  useLocale();
  const enabled = useAppStore((state) => state.localFonts);
  const setState = useAppStore((state) => state.setState);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<string>("prompt");
  const [familyCount, setFamilyCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSupported(localFontsSupported());
    void localFontsPermission().then(setPermission);
  }, []);

  const enable = async () => {
    setBusy(true);
    try {
      const catalog = await loadLocalFonts({ prompt: true });
      const state = await localFontsPermission();
      setPermission(state);
      setFamilyCount(catalog?.families.length ?? 0);
      if (catalog) setState({ localFonts: true });
    } finally {
      setBusy(false);
    }
  };

  const active = enabled && permission === "granted";

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2 text-lg font-semibold">
        <Type className="w-5 h-5 text-primary" />
        <h2>{m.local_fonts()}</h2>
      </div>
      <p className="text-sm text-text-secondary">
        {m.local_fonts_description()}
      </p>
      {!supported ? (
        <p className="text-sm text-text-secondary">
          {m.local_fonts_unsupported()}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={busy}
            onClick={() => (active ? setState({ localFonts: false }) : void enable())}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-semibold transition-all",
              active
                ? "border-primary bg-primary/5 ring-1 ring-primary/15"
                : "border-border hover:border-primary/20 hover:bg-sidebar-hover",
            )}
          >
            {active && <Check className="w-3.5 h-3.5 text-primary" strokeWidth={3} />}
            {active ? m.using_local_fonts() : m.use_local_fonts()}
          </button>
          {permission === "denied" && (
            <span className="text-sm text-text-secondary">
              {m.local_fonts_permission_denied()}
            </span>
          )}
          {familyCount !== null && familyCount > 0 && (
            <span className="text-sm text-text-secondary">{m.font_families_found({ familyCount })}</span>
          )}
          {active && (
            <span className="text-sm text-text-secondary">{m.reopen_to_apply()}</span>
          )}
        </div>
      )}
    </section>
  );
}
