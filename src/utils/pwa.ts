export interface FileLaunchParams {
  files?: readonly FileSystemFileHandle[];
}

export interface FileLaunchQueue {
  setConsumer(consumer: (params: FileLaunchParams) => void): void;
}

export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type FileLaunchError = "multiple-files" | "open-failed";

interface FileLaunchOptions {
  isActive(): boolean;
  openFile(file: File, handle: FileSystemFileHandle, signal: AbortSignal): Promise<void>;
  onStart(): AbortSignal;
  onError(error: FileLaunchError): void;
  onFinish(signal: AbortSignal): void;
}

export function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

/** File launches run in the page; no service worker is involved. */
export function createFileLaunchConsumer(options: FileLaunchOptions) {
  let opening = false;

  return async ({ files }: FileLaunchParams) => {
    if (!files?.length || !options.isActive()) return;
    if (files.length !== 1 || opening) {
      options.onError("multiple-files");
      return;
    }

    opening = true;
    const signal = options.onStart();
    try {
      const handle = files[0];
      const file = await handle.getFile();
      signal.throwIfAborted();
      if (options.isActive()) await options.openFile(file, handle, signal);
    } catch (error) {
      if (!signal.aborted && !isAbortError(error) && options.isActive()) {
        console.error("Failed to open launched file", error);
        options.onError("open-failed");
      }
    } finally {
      opening = false;
      options.onFinish(signal);
    }
  };
}
