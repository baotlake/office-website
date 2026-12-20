import {
  FileText,
  Sheet,
  Presentation,
  FileType2,
} from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { PropsWithChildren } from "react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { InstallAppButton } from "@/components/install-app-button";
import { LocalFontsChip } from "@/components/local-fonts-chip";
import { settingsFocusRing } from "@/components/main/settings-section";

export function Header({ children }: PropsWithChildren<{ className?: string }>) {
  const navigate = useNavigate();
  useLocale();
  const quickActions = [
    {
      type: "docx",
      icon: FileText,
      color:
        "text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/15",
    },
    {
      type: "xlsx",
      icon: Sheet,
      color:
        "text-green-600 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-500/15",
    },
    {
      type: "pptx",
      icon: Presentation,
      color:
        "text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-orange-500/15",
    },
    {
      type: "pdf",
      icon: FileType2,
      color:
        "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/15",
    },
  ];

  return (
    <header className="z-20 flex h-14 w-full shrink-0 items-center justify-between px-4 md:px-5">
      <div className="flex min-w-0 items-center">
        {/* From lg, as wide as the sidebar below (w-56 less the header's
            padding): the fonts chip starts where the main panel does */}
        <Link
          to="/"
          className={cn(
            "flex items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-85 lg:w-[12.75rem]",
            settingsFocusRing,
          )}
        >
          <img src="/logo.svg" className="h-8 w-8" alt="ZIZIYI Office logo" />
          <span className="text-[15px] font-bold tracking-tight text-foreground">
            ZIZIYI Office
          </span>
        </Link>
        {/* Device fonts: near the browser's prompt at the top left */}
        <LocalFontsChip />
      </div>

      {children}

      <div className="flex items-center gap-2">
        <InstallAppButton />
        <div className="hidden items-center gap-0.5 rounded-xl border border-border/80 bg-white/80 p-1 shadow-xs md:flex dark:bg-white/[0.04]">
          {quickActions.map((action) => {
            const type = action.type;
            return (
              <button
                key={action.type}
                type="button"
                onClick={() =>
                  navigate({ to: "/editor", search: { new: action.type } })
                }
                className={cn(
                  "flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors",
                  settingsFocusRing,
                  action.color,
                )}
                title={m.new_document_type({ type })}
                aria-label={m.new_document_type({ type })}
              >
                <action.icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
