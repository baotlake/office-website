import { useEffect, useRef } from "react";
import { APP_ROOT, PRELOAD_HTML } from "@/utils/editor/utils";

/** Preloads OnlyOffice only on the document-opening page. */
export function EditorPreload() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const schedule =
      window.requestIdleCallback ||
      ((callback: () => void) => window.setTimeout(callback, 2_000));
    const id = schedule(() => {
      if (!containerRef.current) return;

      const iframe = document.createElement("iframe");
      iframe.src = APP_ROOT + PRELOAD_HTML;
      iframe.className = "absolute -z-10 hidden h-0 w-0";
      containerRef.current.appendChild(iframe);
    });

    return () => {
      (window.cancelIdleCallback || window.clearTimeout)(id as never);
    };
  }, []);

  return <div ref={containerRef} />;
}
