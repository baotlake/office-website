import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { DocumentType } from "@/utils/editor/types";

/** The site's pages: their scripts come first, so moving between them never waits for the editor's files */
const PAGES = ["/", "/template", "/settings", "/about", "/editor"] as const;

/**
 * Gets the editors ready while the user is on a page of the site, once the
 * page has loaded and the browser is idle:
 *
 * 0. the scripts of the site's other pages, then the editor's api.js (small);
 * 1. the document converter (x2t: opening a file needs it first), the Word
 *    editor and what every editor shares, together;
 * 2. then the spreadsheet and presentation editors, at low priority;
 * 3. then the Visio and PDF editors.
 *
 * With data saver or a 2G connection, only the first step. Opening an
 * editor stops the downloads it doesn't need (warm.ts).
 */
export function EditorPreload() {
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let idle: number | undefined;
    let timer: number | undefined;

    const prewarm = async () => {
      if (signal.aborted) return;
      await Promise.all(PAGES.map((to) => router.preloadRoute({ to }).catch(() => {})));
      if (signal.aborted) return;
      const { warmApiScript, warmEditor, warmFiles, editorFiles, canPrefetchMore } = await import("@/utils/editor/warm");
      const { getPreferredEditorVersion } = await import("@/utils/editor/versions");
      // Not stopped with this page: the next page would start them again.
      // The files of the version new documents open with (the setting).
      const background = { background: true, version: getPreferredEditorVersion() };
      // Small, and what an editor page shows its first screen with
      await warmApiScript(background);
      if (signal.aborted) return;
      // Starts the converter (x2t.ts starts its worker when loaded)
      void import("@/utils/editor/session");
      await warmEditor(DocumentType.Word, background);
      if (signal.aborted || !canPrefetchMore()) return;
      await warmFiles(
        [...editorFiles(DocumentType.Cell), ...editorFiles(DocumentType.Slide)],
        { ...background, priority: "low" },
      );
      if (signal.aborted) return;
      await warmFiles(
        [...editorFiles(DocumentType.Draw), ...editorFiles(DocumentType.Pdf)],
        { ...background, priority: "low" },
      );
    };

    const schedule = () => {
      if (typeof requestIdleCallback === "function") {
        idle = requestIdleCallback(() => void prewarm().catch(() => {}), { timeout: 2000 });
      } else {
        timer = window.setTimeout(() => void prewarm().catch(() => {}), 200);
      }
    };

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      // Downloads in flight go on until an editor that doesn't need them
      // opens; the steps not started yet don't start
      window.removeEventListener("load", schedule);
      if (idle !== undefined) cancelIdleCallback(idle);
      if (timer !== undefined) clearTimeout(timer);
      controller.abort();
    };
  }, [router]);

  return null;
}
