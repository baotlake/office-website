import { useEffect } from "react";
import { APP_ROOT, PRELOAD_HTML } from "@/utils/editor/utils";

/** Preloads the editor runtime after the current page has fully loaded. */
export function EditorPreload() {
  useEffect(() => {
    let iframe: HTMLIFrameElement | undefined;
    let cancelled = false;

    const prewarm = () => {
      if (cancelled) return;

      void import("@/utils/editor/session");
      iframe = document.createElement("iframe");
      iframe.src = APP_ROOT + PRELOAD_HTML;
      iframe.className = "absolute -z-10 hidden h-0 w-0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);
    };

    if (document.readyState === "complete") {
      queueMicrotask(prewarm);
    } else {
      window.addEventListener("load", prewarm, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", prewarm);
      iframe?.remove();
    };
  }, []);

  return null;
}
