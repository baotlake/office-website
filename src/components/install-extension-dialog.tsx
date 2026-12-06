import { useState } from "react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { EXTENSION_STORE_URL } from "@/utils/extension";

interface InstallExtensionDialogProps {
  open: boolean;
  onClose?: () => void;
  onTryDirect?: () => Promise<void>;
}

export default function InstallExtensionDialog({
  open,
  onClose,
  onTryDirect,
}: InstallExtensionDialogProps) {
  useLocale();
  const [directError, setDirectError] = useState("");
  const [loading, setLoading] = useState(false);

  if (!open) return null;

  const handleTryDirect = async () => {
    if (!onTryDirect) return;
    setDirectError("");
    setLoading(true);
    try {
      await onTryDirect();
      onClose?.();
    } catch (e) {
      setDirectError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="w-[400px] bg-popover rounded-2xl shadow-2xl ring-1 ring-foreground/10 overflow-hidden">
        <div className="px-8 pt-8 pb-4 flex flex-col items-center">
          <img src="/logo.svg" alt="ZIZIYI Office" className="mb-4 h-14 w-14" />
          <h2 className="text-lg font-semibold text-foreground">
            {m.extension_required()}
          </h2>
          <p className="text-sm text-muted-foreground mt-1 text-center leading-relaxed">
            {m.extension_required_description()}
          </p>
        </div>

        <div className="px-8 pb-4 space-y-3">
          <a
            href={EXTENSION_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center w-full px-4 py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors text-sm font-medium"
          >
            {m.install_extension()}
          </a>
          <button
            onClick={() => {
              onClose?.();
              window.location.href = "/";
            }}
            className="w-full px-4 py-2 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {m.back_to_home()}
          </button>
        </div>

        {onTryDirect && (
          <div className="px-8 pb-6 pt-2 border-t border-border">
            <button
              onClick={handleTryDirect}
              disabled={loading}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors mx-auto block disabled:opacity-50"
            >
              {loading ? m.loading() : m.try_without_extension()}
            </button>
            {directError && (
              <p className="text-xs text-red-500 text-center mt-2">
                {directError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
