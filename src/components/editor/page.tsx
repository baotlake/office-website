import { useLayoutEffect, useRef, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAppStore, useResolvedLanguage, useHasHydrated } from "@/store";
import {
  API_JS,
  getDocumentType,
  isDocumentExtension,
} from "@/utils/editor/utils";
import { releaseEditorDownloads, warmEditor } from "@/utils/editor/warm";
import { getPreferredEditorVersion } from "@/utils/editor/versions";
import { siteWorkerReady } from "@/utils/site-worker";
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
import { patchDownload, patchPrint } from "@/utils/editor/print";
import { createSaver, extensionOf } from "@/utils/editor/save";
import { createSaveToasts, downloadBlob, showOpenNotice } from "@/components/editor/save-toasts";
import { Toaster } from "@/components/ui/sonner";
import { EditorSkeleton } from "@/components/editor/editor-skeleton";
import { isDarkTheme } from "@/utils/utils";
import {
  getLocalFontCatalog,
  getMergedFonts,
  installFontHooks,
  prepareEditorFonts,
  whenFontPromptSettled,
  whenPageVisible,
} from "@/utils/editor/local-fonts";
import { notifyDocumentClosed, notifyDocumentReady } from "@/utils/app-tools";
import { hasDraftThumbnail, lockDraft, saveDraftThumbnail } from "@/utils/editor/drafts";
import { trackThumbnail, type ThumbnailTracker } from "@/utils/editor/thumbnail";
import { notifyStorageChanged } from "@/hooks/use-storage-usage";
import { LocalFontsCard } from "@/components/local-fonts-card";
import { isViewPosition, readViewPosition, restoreViewPosition } from "@/utils/editor/view-position";

/** How often the position is read while the page is visible */
const VIEW_INTERVAL = 3000;

type CheckpointWindow = Window & {
  Asc?: {
    editor?: { asc_DownloadAs?: (options: unknown) => void };
    asc_CDownloadOptions?: new (fileType: number) => unknown;
    c_oAscFileType?: Record<string, number>;
  };
};

/**
 * Asks the editor for its document as Editor.bin, through a download the
 * server keeps instead of saving (the editor serializes the document when
 * asked; the server only converts Editor.bin to the download format).
 */
function requestCheckpoint(
  win: Window,
  documentType: ReturnType<typeof getDocumentType>,
  onStart: () => void,
) {
  const Asc = (win as CheckpointWindow).Asc;
  const format = { word: "DOCX", cell: "XLSX", slide: "PPTX" }[documentType as string];
  const fileType = format ? Asc?.c_oAscFileType?.[format] : undefined;
  if (!Asc?.editor?.asc_DownloadAs || !Asc.asc_CDownloadOptions || fileType === undefined) return;
  onStart();
  Asc.editor.asc_DownloadAs(new Asc.asc_CDownloadOptions(fileType));
}

function isSameOrigin(url: string) {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** Puts the draft id in the address, so a reload or back/forward reopens it. */
/** Where a document came from: not needed once it is stored as a draft. */
const SOURCE_PARAMS = ["new", "url", "fileType", "fileName", "fileId"];

/**
 * Puts the stored draft's id in the address, so a reload or back/forward
 * reopens it, and drops the document's source (also from the fragment,
 * where the extension may put it). The address has `draft` only while the
 * draft is stored: before the first edit it describes the source instead.
 */
function rememberDraft(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("draft", id);
  for (const name of SOURCE_PARAMS) url.searchParams.delete(name);
  const fragment = new URLSearchParams(url.hash.slice(1));
  if (SOURCE_PARAMS.some((name) => fragment.has(name))) {
    for (const name of SOURCE_PARAMS) fragment.delete(name);
    url.hash = fragment.toString();
  }
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url);
  }
}

/** Which editor version's api.js defined window.DocsAPI (one per version) */
let loadedApiUrl: string | null = null;

export function EditorPage() {
  const server = getEditorServer();
  const navigate = useNavigate();
  const language = useResolvedLanguage();
  const theme = useAppStore((state) => state.theme);
  const hasHydrated = useHasHydrated();
  const isDirty = useRef(false);
  const [showInstallHint, setShowInstallHint] = useState(false);
  // Bumped to rebuild the editor (after a draft checkpoint)
  const [editorGeneration, setEditorGeneration] = useState(0);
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

    const searchParams = new URLSearchParams(window.location.search);
    const fragmentParams = new URLSearchParams(window.location.hash.slice(1));
    const getParam = (name: string) => searchParams.get(name) ?? fragmentParams.get(name);

    const fileId = getParam("fileId");
    const draftId = getParam("draft");
    const newDoc = getParam("new");
    const fileUrl = getParam("url");
    const paramEditing = getParam("editing");
    const paramLang = getParam("lang");
    const paramTheme = getParam("theme");

    const editing = paramEditing === null ? true : paramEditing !== "0";
    const lang = paramLang || language;
    const uiTheme = paramTheme || theme;

    let editor: DocEditor | null = null;
    const controller = new AbortController();
    let apiScript: HTMLScriptElement | null = null;
    let webmcpRegistered = false;
    let thumbnails: ThumbnailTracker | null = null;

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
        // A worker must come from the site: the editor's files are on the CDN or
        // in the extension (new Worker(chrome-extension://…) is refused). Its
        // script is the site's copy, in this version's folder.
        Worker: function Worker(url: string | URL, options?: WorkerOptions) {
          const workerUrl = new URL(url, win.document.baseURI);
          if (workerUrl.origin !== location.origin) {
            const path = workerUrl.pathname;
            const at = path.search(/\/(sdkjs|web-apps)\//);
            const local = at >= 0 ? server.getEditorVersion().root + path.slice(at) : path;
            return new WorkerConstructor(location.origin + local + workerUrl.search, options);
          }
          return new WorkerConstructor(workerUrl.href, options);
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
        // Print: the PDF export is answered with a URL to print, not a download
        patchPrint(iframe.contentWindow, () => server.expectPrint());
        // File → Download as: downloaded; any other export is a save
        patchDownload(iframe.contentWindow, () => server.expectDownload());
      }
      // Opening a file continued its draft: tell the user
      const notice = server.openNotice;
      server.openNotice = null;
      if (notice) showOpenNotice(notice);
      // A long replayed log: fold it into the document now, while the editor
      // holds exactly the replayed edits and has nothing to undo.
      const checkpointing = Boolean(iframe.contentWindow && server.shouldCheckpoint());
      if (checkpointing) {
        requestCheckpoint(iframe.contentWindow!, documentType, () => server.beginCheckpoint());
      }
      // The draft's picture for the drafts list, taken when the user pauses
      if (iframe.contentWindow && !checkpointing) {
        thumbnails = trackThumbnail({
          win: iframe.contentWindow,
          documentType,
          signal: controller.signal,
          getDraftId: () => server.getStoredDraftId(),
          hasThumbnail: hasDraftThumbnail,
          save: (id, thumbnail) =>
            saveDraftThumbnail(id, thumbnail).then((saved) => saved && notifyStorageChanged()),
        });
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
      // The editor that takes a checkpoint is rebuilt right away: the next one
      // restores the position (tracking this one would record its start).
      if (iframe.contentWindow && !checkpointing) {
        void trackViewPosition(iframe.contentWindow, bridge, documentType);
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

    /**
     * Returns to where the user was in this draft, then keeps the position
     * up to date: read every few seconds while the page is visible and when
     * it is hidden, stored only when it changed.
     */
    const trackViewPosition = async (
      win: Window,
      bridge: EditorBridge,
      documentType: ReturnType<typeof getDocumentType>,
    ) => {
      const saved = server.getView();
      // What the restored position reads back as. It can differ from `saved`
      // (in a text document's table, a cursor placed by the API reads as the
      // table's first paragraph): until the user moves, `saved` is kept.
      let restoredAs: string | null = null;
      if (isViewPosition(saved) && (await restoreViewPosition(win, bridge, saved))) {
        restoredAs = JSON.stringify(await readViewPosition(win, bridge, documentType));
      }
      if (controller.signal.aborted) return;
      const update = async () => {
        if (controller.signal.aborted) return;
        const position = await readViewPosition(win, bridge, documentType);
        if (!position || controller.signal.aborted) return;
        if (restoredAs !== null) {
          if (JSON.stringify(position) === restoredAs) return;
          restoredAs = null;
        }
        server.setView(position);
      };
      const timer = window.setInterval(() => {
        if (document.visibilityState === "visible") void update();
      }, VIEW_INTERVAL);
      const onVisibility = () => {
        if (document.visibilityState === "hidden") void update();
      };
      document.addEventListener("visibilitychange", onVisibility);
      controller.signal.addEventListener("abort", () => {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisibility);
      }, { once: true });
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
            chat: true,
            rename: editing,
            protect: editing,
            review: true,
            print: true,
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
      // Editor files from the browser extension, fonts from the CDN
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
      // The editor version of this document (a draft keeps its own)
      const apiUrl = server.getEditorVersion().root + API_JS;
      if (window.DocsAPI?.DocEditor && loadedApiUrl === apiUrl) {
        createEditor();
        return;
      }
      let script = document.querySelector<HTMLScriptElement>(
        `script[src="${apiUrl}"]`,
      );
      if (loadedApiUrl !== apiUrl) {
        // Another version's api.js defined DocsAPI for an earlier document:
        // run this version's (again, if it ran before: its tag won't load twice)
        delete window.DocsAPI;
        script?.remove();
        script = null;
        loadedApiUrl = apiUrl;
      }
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

    // The previous editor is gone: a checkpoint it took can become the base
    server.commitCheckpoint();
    server.onCheckpointReady = () => {
      if (!controller.signal.aborted) setEditorGeneration((generation) => generation + 1);
    };
    // The first edit stored the document: the address now names the draft
    server.onDraftStored = (id) => {
      if (!controller.signal.aborted) rememberDraft(id);
    };
    server.onEdited = () => thumbnails?.markEdited();
    // Saving (Ctrl+S, the Save button) writes the file instead of downloading it
    const save = createSaver(createSaveToasts(), { download: downloadBlob });
    server.saveHandler = async (request) => {
      const result = await save(request);
      // Saved to a new file: list it with the recently opened files
      if (result?.kind === "local" && result.handle !== request.location?.handle) {
        import("@/utils/recent-files")
          .then(({ addRecentFile }) => addRecentFile(result.handle))
          .catch((error) => console.warn("[save] could not remember the file", error));
      }
      return result;
    };

    // Download this editor's files now, all at once, instead of one after
    // another once the editor page asks for them (warm.ts)
    let warmed: ReturnType<typeof getDocumentType> | null = null;
    const warm = (
      fileType: string | null | undefined,
      // Before the document is open: the version new documents get
      version = getPreferredEditorVersion(),
    ) => {
      // Only a known format says which editor (unknown ones would mean Word)
      if (!fileType || !isDocumentExtension(fileType)) return;
      const type = getDocumentType(fileType);
      // Once per editor; a guess from the address may be corrected by the file
      if (type === warmed) return;
      warmed = type;
      // Only a head start: the editor loads its files itself anyway
      warmEditor(type, { priority: "high", version }).catch(() => {});
    };

    const init = async () => {
      // The site's service worker loads the editor's files (from the browser
      // extension when it holds them): active before the editor frame opens,
      // on a first visit too
      const workerReady = siteWorkerReady();
      // The editor's first page (its skeleton) waits for api.js: ask for it
      // before the editor's large files, which would share the bandwidth.
      // The <script> added later (loadEditor) uses this download. A draft's
      // version is only known once it is read: the one new documents get.
      const apiUrl = getPreferredEditorVersion().root + API_JS;
      if (!window.DocsAPI?.DocEditor && !document.querySelector(`link[rel="preload"][href="${apiUrl}"]`)) {
        const link = document.createElement("link");
        link.rel = "preload";
        link.as = "script";
        link.href = apiUrl;
        document.head.appendChild(link);
      }
      // What kind of editor, if the address says
      warm(
        newDoc ||
          getParam("fileType") ||
          extensionOf(getParam("fileName") || "") ||
          extensionOf(fileUrl?.split(/[?#]/)[0] || "") ||
          (!draftId && server.hasDocument() ? server.getDocument().fileType : null),
      );
      // Added font files and device fonts (only with an existing permission
      // grant) must be listed before the editor page reads its font catalog
      // (AllFonts.js): read them while the document opens.
      // Device fonts can only be read in a visible page: a document opened in
      // a background tab waits until it is shown (the time limit starts then).
      const device = useAppStore.getState().localFonts;
      // The click that opened this document may have asked for the device
      // fonts permission: wait for the answer before the time limit starts.
      const fontsReady = (
        device ? whenPageVisible().then(() => whenFontPromptSettled()) : Promise.resolve()
      ).then(() =>
        Promise.race([
          prepareEditorFonts({ device }).then(() => true, () => true),
          new Promise<false>((resolve) => setTimeout(() => resolve(false), 3000)),
        ]),
      );
      const draft = draftId
        ? await server.openDraft(draftId, { signal: controller.signal })
        : null;
      if (draft) {
        // Restored edits that have not been saved to a file
        if (draft.changes && server.getSaveState?.().unsaved !== false) isDirty.current = true;
      } else if (newDoc) {
        await server.openNew(newDoc, { signal: controller.signal });
      } else if (fileUrl && !fileId && isSameOrigin(fileUrl)) {
        // Templates: the site's own files need no extension
        server.openUrl(fileUrl, {
          fileType: getParam("fileType") || "",
          fileName: getParam("fileName") || "",
        });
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
          fileType: getParam("fileType") || "",
          fileName: getParam("fileName") || "",
          loader,
        });
      } else if (draftId || !server.hasDocument()) {
        // The draft is gone (cleaned up or damaged), or a local file that was
        // never edited (opened with a bare /editor) is no longer in memory and
        // can't be read again: go back to choose a document. A blank document
        // has its own address (?new=docx).
        void navigate({ to: "/", replace: true });
        return;
      }
      if (controller.signal.aborted) return;
      if (server.hasDocument()) warm(server.getDocument().fileType, server.getEditorVersion());
      if (server.hasDocument()) {
        const { key } = server.getDocument();
        // Open in another tab too: continue here as a copy (its address is
        // updated once the copy is stored)
        if (!(await lockDraft(key))) {
          const copy = server.forkDraft();
          await lockDraft(copy);
        } else if (draft) {
          rememberDraft(key);
        }
        if (controller.signal.aborted) return;
      }
      if (!(await fontsReady)) console.warn("[local-fonts] reading fonts took over 3 s; opening without them");
      await workerReady;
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
      releaseEditorDownloads();
      notifyDocumentClosed();
      apiScript?.removeEventListener("load", onScriptLoad);
      apiScript?.removeEventListener("error", onScriptError);
      server.onCheckpointReady = null;
      server.onDraftStored = null;
      server.onEdited = null;
      server.saveHandler = null;
      MockSocket.off("connect", server.handleConnect);
      MockSocket.off("disconnect", server.handleDisconnect);
      editor?.destroyEditor?.();
    };
  }, [editorGeneration, hasHydrated, language, navigate, server, theme]);

  return (
    <>
      <InstallExtensionDialog
        open={showInstallHint}
        onClose={() => setShowInstallHint(false)}
        onTryDirect={tryDirectRef.current || undefined}
      />
      {/* Opened straight from a download, the user may not have seen the
          home page's offer: make it here once the editor has loaded. */}
      <LocalFontsCard delay={5000} />
      {/* Save prompts and results: above the editor's status bar, next to its
          own save status (the fonts card is at the bottom right) */}
      <Toaster position="bottom-center" offset={{ bottom: 40 }} />
      <div className="relative w-screen h-screen">
        <EditorSkeleton dark={isDarkTheme(theme)} />
        {/* The editor frame replaces #placeholder: above the skeleton */}
        <div className="relative z-10 h-full w-full">
          <div id="placeholder" />
        </div>
      </div>
    </>
  );
}
