import { Download } from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { usePwa } from "@/components/pwa-provider";

export function InstallAppButton() {
  useLocale();
  const { canInstall, installing, install } = usePwa();
  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => { void install(); }}
      disabled={installing}
      title={m.install_app()}
      aria-label={m.install_app()}
      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-sidebar-hover disabled:opacity-50"
    >
      <Download className="h-4 w-4" />
      <span className="hidden sm:inline">{m.install_app()}</span>
    </button>
  );
}
