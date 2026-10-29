import { Download } from "lucide-react";
import { useLingui } from "@lingui/react/macro";
import { usePwa } from "@/components/pwa-provider";

export function InstallAppButton() {
  const { t } = useLingui();
  const { canInstall, installing, install } = usePwa();
  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => { void install(); }}
      disabled={installing}
      title={t`Install app`}
      aria-label={t`Install app`}
      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium text-foreground hover:bg-sidebar-hover disabled:opacity-50"
    >
      <Download className="h-4 w-4" />
      <span className="hidden sm:inline">{t`Install app`}</span>
    </button>
  );
}
