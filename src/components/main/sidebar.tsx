import { Link } from "@tanstack/react-router";
import {
  Layout,
  Plus,
  FolderOpen,
  Info,
  Settings,
  ArrowUpRight,
  HardDrive,
} from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { isExtensionAvailable, EXTENSION_STORE_URL } from "@/utils/extension";
import { getDocConfig } from "@/lib/document-types";
import { settingsFocusRing } from "@/components/main/settings-section";
import { formatFileSize } from "@/utils/recent-files";
import { useStorageUsage } from "@/hooks/use-storage-usage";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface SidebarProps {
  pathname: string;
}

export function Sidebar({ pathname }: SidebarProps) {
  useLocale();
  const [hasExtension, setHasExtension] = useState(true); // default true to avoid flash

  useEffect(() => {
    // Check immediately and after a delay (content script may not have injected yet)
    const check = () => setHasExtension(isExtensionAvailable());
    check();
    const timer = setTimeout(check, 1500);
    return () => clearTimeout(timer);
  }, []);

  const newDocTypes = [
    { type: "docx", label: m.document() },
    { type: "xlsx", label: m.spreadsheet() },
    { type: "pptx", label: m.presentation() },
    { type: "pdf", label: m.pdf() },
  ];

  const mainItems = [
    { id: "open", label: m.open(), icon: FolderOpen, href: "/" },
    { id: "template", label: m.template(), icon: Layout, href: "/template" },
  ];

  const footerItems = [
    { id: "settings", label: m.settings(), icon: Settings, href: "/settings" },
    { id: "about", label: m.about(), icon: Info, href: "/about" },
  ];

  const navItemClass = (isActive: boolean) =>
    cn(
      "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-all",
      settingsFocusRing,
      isActive
        ? "bg-white text-foreground shadow-xs ring-1 ring-border/70 dark:bg-white/10 dark:ring-white/10"
        : "text-text-secondary hover:bg-white/60 hover:text-foreground dark:hover:bg-white/[0.05]",
    );

  return (
    <aside className="flex w-56 shrink-0 flex-col px-3 pt-1 pb-3">
      {/* New Document Button with Popover */}
      <div className="mb-3">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={cn(
                "flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-all hover:bg-primary/90 active:scale-[0.99]",
                settingsFocusRing,
              )}
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              {m.new()}
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            align="start"
            sideOffset={8}
            className="w-52 rounded-xl border-border/80 bg-popover p-1.5 shadow-md"
          >
            <div className="space-y-0.5">
              {newDocTypes.map(({ type, label }) => {
                const doc = getDocConfig(type);
                const Icon = doc.icon;
                return (
                  <Link
                    key={type}
                    to="/editor"
                    search={{ new: type }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-sidebar-hover",
                      settingsFocusRing,
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                        doc.lightBgColor,
                        "dark:bg-white/[0.06]",
                      )}
                    >
                      <Icon className={cn("h-4 w-4", doc.color)} />
                    </span>
                    <span>{label}</span>
                  </Link>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <nav className="flex-1 space-y-1">
        {mainItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.id}
              to={item.href}
              className={navItemClass(isActive)}
            >
              <item.icon
                className={cn(
                  "h-4 w-4 shrink-0",
                  isActive ? "text-primary" : "text-text-secondary",
                )}
              />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 pt-3">
        {!hasExtension && EXTENSION_STORE_URL && (
          <a
            href={EXTENSION_STORE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "group block rounded-xl border border-border/80 bg-white/80 p-3 shadow-xs transition-colors hover:border-primary/40 dark:bg-white/[0.04]",
              settingsFocusRing,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {m.get_extension()}
              </span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                Chrome
                <ArrowUpRight className="h-2.5 w-2.5" />
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {m.extension_prompt_title()}
            </p>
          </a>
        )}

        <div className="space-y-1 border-t border-border/60 pt-3">
          {footerItems.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.id}
                to={item.href}
                className={navItemClass(isActive)}
              >
                <item.icon
                  className={cn(
                    "h-4 w-4 shrink-0",
                    isActive ? "text-primary" : "text-text-secondary",
                  )}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>

        <StorageIndicator active={pathname === "/settings"} />
      </div>
    </aside>
  );
}

/**
 * What drafts and font files take in this browser; opens the settings'
 * storage group to clean up. Hidden while nothing is stored.
 */
function StorageIndicator({ active }: { active: boolean }) {
  const { usage } = useStorageUsage();
  if (!usage || usage.total === 0) return null;

  const draftsPct = Math.round((usage.draftsSize / usage.total) * 100);
  const fontsPct = 100 - draftsPct;

  return (
    <Link
      to="/settings"
      hash="storage"
      title={m.storage_details({
        drafts: usage.drafts.length,
        fonts: usage.fontFiles,
      })}
      className={cn(
        "group block rounded-xl px-3 py-2 transition-colors",
        settingsFocusRing,
        active
          ? "text-foreground"
          : "text-text-secondary hover:bg-white/60 hover:text-foreground dark:hover:bg-white/[0.05]",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-medium">
          <HardDrive className="h-3.5 w-3.5 text-text-secondary/80" />
          {m.settings_storage()}
        </span>
        <span className="tabular-nums text-text-secondary/80">
          {formatFileSize(usage.total)}
        </span>
      </div>

      <div className="mt-1.5 flex h-1 w-full gap-0.5 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/10">
        {usage.draftsSize > 0 && (
          <div
            className="h-full rounded-full bg-slate-400/80 transition-all dark:bg-zinc-400"
            style={{ width: `${Math.max(draftsPct, 6)}%` }}
          />
        )}
        {usage.fontsSize > 0 && (
          <div
            className="h-full rounded-full bg-slate-300 transition-all dark:bg-zinc-600"
            style={{ width: `${Math.max(fontsPct, 6)}%` }}
          />
        )}
      </div>
    </Link>
  );
}
