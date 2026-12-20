import {
  createContext, useCallback, useContext, useEffect, useRef, useState,
  type ReactNode,
} from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { registerSiteWorker } from "@/utils/site-worker";
import {
  createFileLaunchConsumer,
  isAbortError,
  type FileLaunchError,
  type InstallPromptEvent,
} from "@/utils/pwa";

interface PwaContextValue {
  canInstall: boolean;
  installing: boolean;
  install(): Promise<void>;
  openingFile: boolean;
  fileError: FileLaunchError | null;
  openSelectedFile(file: File, handle?: FileSystemFileHandle): Promise<void>;
}

const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa() {
  const context = useContext(PwaContext);
  if (!context) throw new Error("PwaProvider is missing");
  return context;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const router = useRouter();
  const mounted = useRef(false);
  const fileOpen = useRef<AbortController | null>(null);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);
  const [fileError, setFileError] = useState<FileLaunchError | null>(null);

  const canOpenFile = useCallback(() =>
    mounted.current && window.location.pathname.replace(/\/$/, "") === "/open", []);

  const cancelFileOpen = useCallback(() => {
    fileOpen.current?.abort();
    fileOpen.current = null;
    if (mounted.current) setOpeningFile(false);
  }, []);

  const beginFileOpen = useCallback(() => {
    fileOpen.current?.abort();
    const controller = new AbortController();
    fileOpen.current = controller;
    setOpeningFile(true);
    setFileError(null);
    return controller.signal;
  }, []);

  const finishFileOpen = useCallback((signal: AbortSignal) => {
    if (fileOpen.current?.signal !== signal) return;
    fileOpen.current = null;
    if (mounted.current) setOpeningFile(false);
  }, []);

  const openFile = useCallback(async (
    file: File, handle: FileSystemFileHandle | undefined, signal: AbortSignal,
  ) => {
    const [{ getEditorServer }, { openLocalFile }] = await Promise.all([
      import("@/utils/editor/session"),
      import("@/utils/editor/open-file"),
    ]);
    signal.throwIfAborted();
    if (!canOpenFile()) return;
    // Continues the file's draft if it has one
    const draft = await openLocalFile(getEditorServer(), file, { signal, handle });
    signal.throwIfAborted();
    if (!canOpenFile()) return;

    if (handle) {
      try {
        const { addRecentFile } = await import("@/utils/recent-files");
        await addRecentFile(handle);
      } catch (error) {
        // A storage failure must not prevent the granted file from opening.
        console.error("Failed to remember launched file", error);
      }
    }
    signal.throwIfAborted();
    if (canOpenFile()) {
      await navigate(
        draft ? { to: "/editor", search: { draft }, replace: true } : { to: "/editor", replace: true },
      );
    }
  }, [canOpenFile, navigate]);

  // The site's service worker (editor files from the extension or the CDN,
  // cached): registered on any page, so the first editor opened is handled
  useEffect(() => {
    void registerSiteWorker();
  }, []);

  useEffect(() => {
    mounted.current = true;
    const onInstallPrompt = (event: Event) => {
      if (window.matchMedia("(display-mode: standalone)").matches) return;
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // A route transition invalidates the task even if the user comes back to
    // /open before a pending read or conversion completes.
    const unsubscribe = router.subscribe("onBeforeNavigate", cancelFileOpen);

    const consume = createFileLaunchConsumer({
      isActive: canOpenFile,
      openFile,
      onStart: beginFileOpen,
      onError: setFileError,
      onFinish: finishFileOpen,
    });
    window.launchQueue?.setConsumer((params) => { void consume(params); });

    return () => {
      mounted.current = false;
      cancelFileOpen();
      unsubscribe();
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.launchQueue?.setConsumer(() => {});
    };
  }, [canOpenFile, openFile, router, cancelFileOpen, beginFileOpen, finishFileOpen]);

  const install = async () => {
    if (!installPrompt || installing) return;
    setInstalling(true);
    setInstallPrompt(null);
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      console.error("Failed to show app installation prompt", error);
    } finally {
      if (mounted.current) setInstalling(false);
    }
  };

  const openSelectedFile = async (file: File, handle?: FileSystemFileHandle) => {
    if (fileOpen.current || !canOpenFile()) return;
    const signal = beginFileOpen();
    try {
      await openFile(file, handle, signal);
    } catch (error) {
      if (!signal.aborted && !isAbortError(error) && canOpenFile()) {
        console.error("Failed to open selected file", error);
        setFileError("open-failed");
      }
    } finally {
      finishFileOpen(signal);
    }
  };

  return (
    <PwaContext.Provider value={{
      canInstall: Boolean(installPrompt), installing, install,
      openingFile, fileError, openSelectedFile,
    }}>
      {children}
    </PwaContext.Provider>
  );
}
