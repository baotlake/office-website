import { Link } from "@tanstack/react-router";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { FolderOpen, Layout, Settings, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface MobileNavProps {
  pathname: string;
  className?: string;
}

export function MobileNav({ pathname, className }: MobileNavProps) {
  useLocale();

  const navItems = [
    { id: "open", label: m.open(), icon: FolderOpen, href: "/" },
    { id: "template", label: m.template(), icon: Layout, href: "/template" },
    { id: "settings", label: m.settings(), icon: Settings, href: "/settings" },
    { id: "about", label: m.about(), icon: Info, href: "/about" },
  ];

  return (
    <nav
      className={cn(
        "flex items-center justify-around border-t border-border/80 bg-white/90 px-2 py-1.5 pb-safe backdrop-blur-lg dark:bg-[#141414]/90",
        className,
      )}
    >
      {navItems.map((item) => {
        const isActive = pathname === item.href;
        return (
          <Link
            key={item.id}
            to={item.href}
            className={cn(
              "flex min-w-[64px] flex-col items-center justify-center gap-1 rounded-xl px-3 py-1.5 transition-colors",
              isActive
                ? "bg-primary/10 text-primary"
                : "text-text-secondary hover:text-foreground active:bg-muted",
            )}
          >
            <item.icon
              className={cn(
                "h-5 w-5",
                isActive ? "text-primary" : "text-text-secondary",
              )}
              strokeWidth={isActive ? 2.2 : 1.8}
            />
            <span className="text-[10px] font-medium leading-none">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
