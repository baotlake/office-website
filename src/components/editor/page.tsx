import { useLayoutEffect, useRef, useEffect, useState } from "react";
import { useAppStore, useResolvedLanguage, useHasHydrated } from "@/store";
import {
  API_JS,
  APP_ROOT,
  getDocumentType,
  PRELOAD_HTML,
} from "@/utils/editor/utils";
import io, { MockSocket } from "@/utils/editor/socket";
import { createFetchProxy } from "@/utils/editor/fetch";
import { createXHRProxy } from "@/utils/editor/xhr";
import { DocEditor } from "@/utils/editor/types";
import { createExtensionLoader } from "@/utils/extension";
import InstallExtensionDialog from "@/components/install-extension-dialog";
import { getEditorServer } from "@/utils/editor/session";
import { EditorBridge } from "@/utils/editor/bridge";
import { registerOfficeTools } from "@/utils/editor/webmcp";
import { patchImageExport } from "@/utils/editor/image-export";
import { getLocalFontCatalog, getMergedFonts, installFontHooks, prepareEditorFonts, whenPageVisible } from "@/utils/editor/local-fonts";
import { notifyDocumentClosed, notifyDocumentReady } from "@/utils/app-tools";

export function EditorPage() {
  const server = getEditorServer();
  const language = useResolvedLanguage();
  const theme = useAppStore((state) => state.theme);
  const hasHydrated = useHasHydrated();
  const isDirty = useRef(false);
  const [showInstallHint, setShowInstallHint] = useState(false);
  const tryDirectRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, []);

  useLayoutEffect(() => {
    if (!hasHydrated) return;

    const apiUrl = APP_ROOT + API_JS;
    const searchParams = new URLSearchParams(window.location.search);

    const fileId = searchParams.get("fileId");
    const newDoc = searchParams.get("new");
    const fileUrl = searchParams.get("url");
    const paramEditing = searchParams.get("editing");
    const paramLang = searchParams.get("lang");
    const paramTheme = searchParams.get("theme");

    const editing = paramEditing === null ? true : paramEditing !== "0";
    const lang = paramLang || language;
    const uiTheme = paramTheme || theme;

    let editor: DocEditor | null = null;
    const controller = new AbortController();
    let apiScript: HTMLScriptElement | null = null;
    let webmcpRegistered = false;

    MockSocket.on("connect", server.handleConnect);
    MockSocket.on("disconnect", server.handleDisconnect);

    const onAppReady = () => {
      if (controller.signal.aborted) return;
      const iframe = document.querySelector<HTMLIFrameElement>(
        'iframe[name="frameEditor"]',
      );
      const win = iframe?.contentWindow as typeof window;
      const iframeDoc = iframe?.contentDocument;
      if (!iframeDoc || !win) {
        throw new Error("Iframe not loaded");
      }

      const xhr = createXHRProxy(win.XMLHttpRequest, () => win.document.baseURI);
      const fetchProxy = createFetchProxy(win);
      const WorkerConstructor = win.Worker;

      xhr.use((request: Request) => {
        return server.handleRequest(request);
      });
      fetchProxy.use((request: Request) => {
        return server.handleRequest(request);
      });
      Object.assign(win, {
        io,
        XMLHttpRequest: xhr,
        fetch: fetchProxy,
        Worker: function Worker(url: string, options?: WorkerOptions) {
          const workerUrl = new URL(url, location.origin);
          return new WorkerConstructor(
            workerUrl.href.replace(workerUrl.origin, location.origin),
            options,
          );
        },
      });
    };

    // Expose the document to in-browser agents via WebMCP.
    const onDocumentReady = (
      title: string,
      documentType: ReturnType<typeof getDocumentType>,
    ) => {
      if (controller.signal.aborted || webmcpRegistered) return;
      const iframe = document.querySelector<HTMLIFrameElement>(
        'iframe[name="frameEditor"]',
      );
      if (!iframe) return;
      if (getLocalFontCatalog() && !getMergedFonts()) {
        console.warn("[local-fonts] the editor read its font list before the device fonts were added");
      }
      // "Download as JPG/PNG" via PDF + x2t (no doctrenderer in the browser)
      if (iframe.contentWindow) {
        patchImageExport(iframe.contentWindow, (format) => server.expectImageExport(format));
      }
      notifyDocumentReady(
        { title: server.getDocument().title || title, documentType },
        () => isDirty.current,
      );
      let bridge: EditorBridge;
      try {
        bridge = new EditorBridge(iframe);
      } catch (error) {
        console.warn("[webmcp] editor bridge unavailable", error);
        return;
      }
      webmcpRegistered = true;
      const registered = registerOfficeTools({
        bridge,
        documentType,
        getTitle: () => server.getDocument().title || title,
        signal: controller.signal,
      });
      if (import.meta.env.DEV) {
        // Dev helpers; `await runOfficeSmoke()` checks WebMCP against this editor.
        Object.assign(window, {
          editorBridge: bridge,
          editorServer: server,
          runOfficeSmoke: (options?: { exportFile?: boolean }) =>
            import("@/utils/editor/webmcp.smoke").then((m) =>
              m.runOfficeSmoke({ frame: iframe, bridge, documentType, ...options }),
            ),
        });
        console.info(`[webmcp] Office tools ${registered ? "registered" : "skipped (no modelContext)"}`);
      }
    };

    const createEditor = () => {
      if (controller.signal.aborted) return;
      const doc = server.getDocument();
      const user = server.getUser();
      const documentType = getDocumentType(doc.fileType);

      server.setClient({
        buildVersion: window.DocsAPI!.DocEditor.version(),
      });
      editor = new window.DocsAPI!.DocEditor("placeholder", {
        document: {
          fileType: doc.fileType,
          key: doc.key,
          title: doc.title,
          url: doc.url,
          permissions: {
            edit: editing,
            chat: false,
            rename: editing,
            protect: editing,
            review: false,
            print: false,
          },
        },
        documentType,
        editorConfig: {
          lang,
          coEditing: {
            mode: "fast",
            change: false,
          },
          user: {
            ...user,
          },
          customization: {
            uiTheme,
            features: {
              spellcheck: {
                change: false,
              },
            },
            logo: {
              image: location.origin + "/logo-name_black.svg",
              imageDark: location.origin + "/logo-name_white.svg",
              url: location.origin,
            },
          },
        },
        events: {
          onAppReady: () => {
            onAppReady();
          },
          onDocumentReady: () => {
            onDocumentReady(doc.title, documentType);
          },
          onDocumentStateChange: (e: { data: boolean }) => {
            if (e.data) {
              isDirty.current = true;
            }
          },
          onSaveDocument: () => {
            isDirty.current = false;
          },
          onSave: () => {
            isDirty.current = false;
          },
          writeFile: async () => {
            isDirty.current = false;
          },
        },
        type: "desktop",
        width: "100%",
        height: "100%",
      });
      // Device fonts: api.js sets the frame's src before inserting it, so the
      // frame's initial window is reused by the editor page and hooks set on
      // it now are in place when the editor loads AllFonts.js.
      const frame = document.querySelector<HTMLIFrameElement>('iframe[name="frameEditor"]');
      if (frame?.contentWindow && getLocalFontCatalog()) installFontHooks(frame.contentWindow);
      Object.assign(window, {
        editor,
      });
      return editor;
    };

    const onScriptLoad = () => {
      createEditor();
    };
    const onScriptError = (event: Event) => {
      if (!controller.signal.aborted) {
        console.error("Failed to load DocsAPI script", event);
      }
    };

    const loadEditor = () => {
      if (controller.signal.aborted) return;
      if (window.DocsAPI?.DocEditor) {
        createEditor();
        return;
      }
      let script = document.querySelector<HTMLScriptElement>(
        `script[src="${apiUrl}"]`,
      );
      const isNewScript = !script;
      if (!script) {
        script = document.createElement("script");
        script.src = apiUrl;
      }
      apiScript = script;
      script.addEventListener("load", onScriptLoad, { once: true });
      script.addEventListener("error", onScriptError, { once: true });
      if (isNewScript) document.head.appendChild(script);
    };

    const init = async () => {
      // Added font files and device fonts (only with an existing permission
      // grant) must be listed before the editor page reads its font catalog
      // (AllFonts.js): read them while the document opens.
      // Device fonts can only be read in a visible page: a document opened in
      // a background tab waits until it is shown (the time limit starts then).
      const device = useAppStore.getState().localFonts;
      const fontsReady = (device ? whenPageVisible() : Promise.resolve()).then(() =>
        Promise.race([
          prepareEditorFonts({ device }).then(() => true, () => true),
          new Promise<false>((resolve) => setTimeout(() => resolve(false), 3000)),
        ]),
      );
      if (newDoc) {
        await server.openNew(newDoc, { signal: controller.signal });
      } else if (fileUrl && !fileId) {
        const { loader, tryDirect } = createExtensionLoader({
          onWaiting: () => {
            if (!controller.signal.aborted) setShowInstallHint(true);
          },
          onReady: () => {
            if (!controller.signal.aborted) setShowInstallHint(false);
          },
        });
        tryDirectRef.current = tryDirect;
        server.openUrl(fileUrl, {
          fileType: searchParams.get("fileType") || "",
          fileName: searchParams.get("fileName") || "",
          loader,
        });
      } else if (!server.hasDocument()) {
        await server.openNew(undefined, { signal: controller.signal });
      }
      if (!(await fontsReady)) console.warn("[local-fonts] reading fonts took over 3 s; opening without them");
      if (controller.signal.aborted) return;
      loadEditor();
    };

    void init().catch((error) => {
      if (!controller.signal.aborted) {
        console.error("Failed to initialize editor", error);
      }
    });

    return () => {
      controller.abort();
      notifyDocumentClosed();
      apiScript?.removeEventListener("load", onScriptLoad);
      apiScript?.removeEventListener("error", onScriptError);
      MockSocket.off("connect", server.handleConnect);
      MockSocket.off("disconnect", server.handleDisconnect);
      editor?.destroyEditor?.();
    };
  }, [hasHydrated, language, server, theme]);

  return (
    <>
      <InstallExtensionDialog
        open={showInstallHint}
        onClose={() => setShowInstallHint(false)}
        onTryDirect={tryDirectRef.current || undefined}
      />
      <div className="w-screen h-screen">
        <div id="placeholder">
          <iframe className="hidden h-0 w-0" src={APP_ROOT + PRELOAD_HTML} />
        </div>
      </div>
    </>
  );
}
