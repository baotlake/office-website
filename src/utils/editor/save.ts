/**
 * Saving a document to a file. Design: docs/saving.md.
 *
 * The draft (drafts.ts) is the working copy: every edit is stored there
 * first. A *location* is where the document is saved; saving writes the
 * working copy there. Only local files exist for now (File System Access
 * handles, Chromium); cloud storage would be another location kind with the
 * same steps (permission, conflict check, write).
 *
 * Saving never downloads by itself: without a writable file it asks for a
 * place to save (save picker), and without the API (Safari, Firefox) it
 * says the edits are kept in the browser and offers a download.
 */

export interface LocalLocation {
  kind: "local";
  handle: FileSystemFileHandle;
  /** The file's name when it was opened or last saved */
  name: string;
  /**
   * The file as we last saw it (modification time and size): a different
   * one means it was changed elsewhere since.
   */
  version?: string;
}

export type DocumentLocation = LocalLocation;

export interface SaveRequest {
  /** File name to suggest, with the extension of `ext` */
  name: string;
  /** Extension of the produced file */
  ext: string;
  /** The produced file; null when the conversion failed */
  data: Promise<Blob | null>;
  location: DocumentLocation | null;
}

/** Where it was saved, or null when it was not (kept in the draft only). */
export type SaveResult = DocumentLocation | null;

/** What the user answered to a question about saving. */
export type SaveAnswer = "yes" | "save-as" | "no";

/**
 * The interface the save steps use to talk to the user. `ask` resolves when
 * the user answers: in the click handler, so that the next step (a
 * permission prompt or a file picker) has the user activation it needs.
 */
export interface SaveUi {
  ask(question: "permission" | "pick" | "conflict", name: string): Promise<SaveAnswer>;
  saved(name: string): void;
  /** Not saved to a file; the edits stay in the draft. `download` gets a copy. */
  kept(name: string, download: () => void): void;
  failed(name: string, error: unknown): void;
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (options: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "readwrite" }) => Promise<PermissionState>;
  createWritable?: () => Promise<FileSystemWritableFileStream>;
};

type SavePickerWindow = {
  showSaveFilePicker?: (options: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
};

const MIME_TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  txt: "text/plain",
  csv: "text/csv",
};

export function fileVersion(file: File) {
  return `${file.lastModified}:${file.size}`;
}

export function extensionOf(name: string) {
  const match = /\.([^.]+)$/.exec(name);
  return match ? match[1]!.toLowerCase() : "";
}

/** `name` with the extension `ext` (a .doc saved as docx is name.docx). */
export function withExtension(name: string, ext: string) {
  return (name.replace(/\.[^.]*$/, "") || "document") + "." + ext;
}

export function canPickSaveLocation(win: unknown = globalThis) {
  return typeof (win as SavePickerWindow).showSaveFilePicker === "function";
}

export function localLocation(handle: FileSystemFileHandle, file?: File): LocalLocation {
  return { kind: "local", handle, name: handle.name, version: file ? fileVersion(file) : undefined };
}

/**
 * The permission to write the file, asked for if needed. A request without
 * user activation fails: "prompt" then means asking again from a click.
 */
async function writePermission(handle: PermissionHandle): Promise<PermissionState> {
  try {
    const state = (await handle.queryPermission?.({ mode: "readwrite" })) ?? "granted";
    if (state !== "prompt" || !handle.requestPermission) return state;
    return await handle.requestPermission({ mode: "readwrite" });
  } catch {
    return "prompt";
  }
}

/** A file picked to save to; null if cancelled; "needs-click" without user activation. */
async function pickFile(name: string, ext: string, win: SavePickerWindow) {
  try {
    const mime = MIME_TYPES[ext] ?? "application/octet-stream";
    return await win.showSaveFilePicker!({
      suggestedName: name,
      types: [{ accept: { [mime]: ["." + ext] } }],
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return null;
    if (error instanceof DOMException && error.name === "SecurityError") return "needs-click" as const;
    throw error;
  }
}

export function createSaver(
  ui: SaveUi,
  {
    win = globalThis as unknown as SavePickerWindow,
    download,
  }: {
    win?: SavePickerWindow;
    /** Downloads a copy (the fallback without the File System Access API) */
    download: (blob: Blob, name: string) => void;
  },
) {
  const keep = (request: SaveRequest) => {
    ui.kept(request.name, () => {
      void request.data.then((blob) => blob && download(blob, request.name));
    });
    return null;
  };

  const write = async (handle: PermissionHandle, request: SaveRequest): Promise<SaveResult> => {
    const blob = await request.data;
    if (!blob) {
      ui.failed(request.name, new Error("The document could not be converted"));
      return null;
    }
    if (!handle.createWritable) {
      ui.failed(handle.name, new Error("Writing files is not supported"));
      return keep(request);
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
    ui.saved(handle.name);
    return localLocation(handle, await handle.getFile());
  };

  const saveAs = async (request: SaveRequest): Promise<SaveResult> => {
    if (!canPickSaveLocation(win)) return keep(request);
    let handle = await pickFile(request.name, request.ext, win);
    if (handle === "needs-click") {
      if ((await ui.ask("pick", request.name)) !== "yes") return keep(request);
      handle = await pickFile(request.name, request.ext, win);
    }
    if (!handle || handle === "needs-click") return keep(request);
    return write(handle, request);
  };

  const saveTo = async (location: LocalLocation, request: SaveRequest): Promise<SaveResult> => {
    const handle = location.handle as PermissionHandle;
    let permission = await writePermission(handle);
    if (permission === "prompt") {
      if ((await ui.ask("permission", location.name)) !== "yes") return keep(request);
      permission = await writePermission(handle);
    }
    if (permission !== "granted") return saveAs(request);

    let current: File;
    try {
      current = await handle.getFile();
    } catch {
      // Moved or deleted since it was opened
      return saveAs(request);
    }
    if (location.version && fileVersion(current) !== location.version) {
      const answer = await ui.ask("conflict", location.name);
      if (answer === "save-as") return saveAs(request);
      if (answer !== "yes") return keep(request);
    }
    return write(handle, request);
  };

  return async function save(request: SaveRequest): Promise<SaveResult> {
    try {
      const location = request.location;
      // A file of another format (e.g. a .doc saved as docx) is not overwritten
      if (location?.kind === "local" && extensionOf(location.name) === request.ext) {
        return await saveTo(location, request);
      }
      return await saveAs(request);
    } catch (error) {
      console.warn("[save] could not save", error);
      ui.failed(request.name, error);
      return null;
    }
  };
}
