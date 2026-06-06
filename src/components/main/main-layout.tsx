import { useEffect, useRef } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Header } from "@/components/main/header";
import { Sidebar } from "@/components/main/sidebar";
import { DragDropOverlay } from "@/components/drag-drop-overlay";
import { useAppStore } from "@/store";
import { addRecentFile } from "@/utils/recent-files";
import { cn } from "@/lib/utils";
import { MobileNav } from "@/components/main/mobile-nav";
import { ExtensionPrompt } from "@/components/extension-prompt";
import { isDarkTheme } from "@/utils/utils";
import { APP_ROOT, PRELOAD_HTML } from "@/utils/editor/utils";

export function MainLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const { server, theme } = useAppStore();
  const preloadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const idle =
      window.requestIdleCallback || ((cb: () => void) => window.setTimeout(cb, 2000));
    const id = idle(() => {
      if (!preloadRef.current) return;
      const iframe = document.createElement("iframe");
      iframe.src = APP_ROOT + PRELOAD_HTML;
      iframe.className = "absolute -z-10 hidden h-0 w-0";
      preloadRef.current.appendChild(iframe);
    });
    return () => {
      (window.cancelIdleCallback || window.clearTimeout)(id as never);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDarkTheme(theme));
  }, [theme]);

  return (
    <div
      className={cn(
        "relative flex h-screen flex-col overflow-hidden font-sans text-slate-900 transition-colors duration-500 dark:bg-[#0b0b0b] dark:text-white",
        "bg-muted",
      )}
    >
      <div className="pointer-events-none absolute inset-0 z-0 hidden overflow-hidden dark:block">
        <div className="absolute top-[-10%] left-[-10%] h-[50%] w-[50%] rounded-full bg-primary/8 blur-[120px]" />
        <div className="absolute right-[-10%] bottom-[-10%] h-[50%] w-[50%] rounded-full bg-primary/6 blur-[100px]" />
        <div className="absolute top-[20%] right-[10%] h-[30%] w-[30%] rounded-full bg-primary/3 blur-[100px]" />
      </div>

      <Header />
      <div className="relative z-10 flex flex-1 flex-col overflow-hidden md:flex-row">
        <div className="hidden md:flex">
          <Sidebar pathname={pathname} />
        </div>
        <main
          className={cn(
            "relative flex flex-1 flex-col overflow-hidden rounded-none shadow-none transition-colors duration-500 md:mb-3 md:rounded-2xl md:shadow-xl",
            "bg-white backdrop-blur-3xl dark:bg-[#141414]/60 dark:md:border dark:md:border-white/10",
          )}
        >
          <div className="custom-scrollbar flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-6xl p-4 pb-24 md:p-8 md:pb-8">
              {children}
            </div>
          </div>
        </main>
        <div className="hidden w-3 md:block" />
      </div>

      <div className="fixed right-0 bottom-0 left-0 z-50 md:hidden">
        <MobileNav pathname={pathname} />
      </div>

      <ExtensionPrompt />

      <DragDropOverlay
        onFileDrop={async (file, handle) => {
          if (handle) {
            try {
              await addRecentFile(handle);
            } catch (err) {
              console.error("Failed to save dropped file to recent:", err);
            }
          }
          await server.open(file);
          await navigate({ to: "/editor" });
        }}
      />

      <style>{`
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: var(--border);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: var(--text-secondary);
        }
      `}</style>

      <div ref={preloadRef} />
    </div>
  );
}
