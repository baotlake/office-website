import { converter } from "./x2t";
import { getExportFonts } from "./fonts";
import { MockSocket } from "./socket";
import {
  User,
  Participant,
  AscSaveTypes,
  ServerOptions,
  DocumentType,
  AvsFileType,
} from "./types";
import {
  getDocumentType,
  getFileExt,
  getFileNameFromUrl,
  normalizeFileType,
} from "./utils";
import { allPlugins, featuredPlugins, getPluginsData } from "./plugins";
import { countZipEntries, type ImageExportFormat } from "./image-export";
import { handleLocalFontRequest } from "./local-fonts";
import {
  addDraftFile,
  hasUnsavedEdits,
  loadDraft,
  markDraftSaved,
  saveDraftSnapshot,
  saveDraftView,
  writeDraft,
  writeDraftChanges,
  type DraftData,
  type DraftState,
  type FileSource,
  type SavedRevision,
} from "./drafts";
import {
  getActiveEditorVersion,
  getEditorVersion,
  getPreferredEditorVersion,
  setActiveEditorVersion,
  type EditorVersion,
} from "./versions";
import { extensionOf, fileVersion, localLocation, withExtension, type DocumentLocation, type SaveRequest, type SaveResult } from "./save";

const blankDocumentFiles: Partial<Record<DocumentType, string>> = {
  [DocumentType.Word]: "/blank/docx-v1.bin",
  [DocumentType.Cell]: "/blank/xlsx-v1.bin",
  [DocumentType.Slide]: "/blank/pptx-v1.bin",
  [DocumentType.Pdf]: "/blank/pdf-v1.bin",
};

function mergeBuffers(buffers: Uint8Array[]) {
  const totalLength = buffers.reduce((acc, buffer) => acc + buffer.length, 0);
  const mergedBuffer = new Uint8Array(totalLength);
  let offset = 0;
  for (const buffer of buffers) {
    mergedBuffer.set(buffer, offset);
    offset += buffer.length;
  }
  return mergedBuffer;
}

function startsWithText(data: Uint8Array, text: string) {
  return (
    data.length >= text.length &&
    [...text].every((char, i) => data[i] === char.charCodeAt(0))
  );
}

function isPdfData(data: Uint8Array) {
  return startsWithText(data, "%PDF-");
}

/** Editor.bin starts with the document type: DOCY, XLSY or PPTY */
function isEditorBin(data: Uint8Array) {
  return ["DOCY", "XLSY", "PPTY"].some((magic) => startsWithText(data, magic));
}

const BLOB_PREFIX_UTF16 = [..."blob:"].flatMap((char) => [char.charCodeAt(0), 0]);

/**
 * The editor draws images from the URLs it was given, which are blob: URLs
 * that x2t cannot read. In the renderer stream each one is a UTF-16LE string
 * after its int32 byte length; swap it for the media path x2t can find.
 */
function replaceBlobUrls(stream: Uint8Array, paths: Map<string, string>) {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const parts: Uint8Array[] = [];
  let copied = 0;
  for (let i = 4; i + BLOB_PREFIX_UTF16.length <= stream.length; i++) {
    if (!BLOB_PREFIX_UTF16.every((byte, j) => stream[i + j] === byte)) continue;
    const length = view.getInt32(i - 4, true);
    if (length <= 0 || length % 2 || i + length > stream.length) continue;
    let url = "";
    for (let k = 0; k < length; k += 2) {
      url += String.fromCharCode(stream[i + k]! | (stream[i + k + 1]! << 8));
    }
    const path = paths.get(url);
    if (!path) continue;

    const replacement = new Uint8Array(4 + path.length * 2);
    const replacementView = new DataView(replacement.buffer);
    replacementView.setInt32(0, path.length * 2, true);
    for (let k = 0; k < path.length; k++) {
      replacementView.setUint16(4 + k * 2, path.charCodeAt(k), true);
    }
    parts.push(stream.subarray(copied, i - 4), replacement);
    copied = i + length;
    i = copied - 1;
  }
  if (!parts.length) return stream;
  return mergeBuffers([...parts, stream.subarray(copied)]);
}

function randomId() {
  return Math.random().toString(36).substring(2, 9) + Date.now().toString(36);
}

/** The edits in a saveChanges message: a JSON array of serialized changes. */
function parseChanges(changes: unknown): string[] {
  const list = typeof changes === "string" ? JSON.parse(changes) : changes;
  if (!Array.isArray(list) || list.some((change) => typeof change !== "string")) {
    throw new Error("Unsupported changes format");
  }
  return list;
}

/** "macrosArray" as UTF-16, as it appears in a serialized change */
const MACROS_MARK = [..."macrosArray"].map((char) => char + "\0").join("");

/**
 * Whether a batch of edits only records the editor's own bookkeeping, not a
 * change the user made. The spreadsheet editor, after the first save,
 * sends its macro settings (a change holding "macrosArray") with a small
 * marker change: the saved file is the same, so it does not unsave it.
 */
export function isBookkeepingBatch(changes: string[]) {
  let macros = false;
  for (const change of changes) {
    const data = change.slice(change.indexOf(";") + 1);
    let bytes: string;
    try {
      bytes = atob(data);
    } catch {
      return false;
    }
    if (bytes.includes(MACROS_MARK)) macros = true;
    else if (bytes.length > 16) return false;
  }
  return macros;
}

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/webp": "webp",
  "image/tiff": "tiff",
  "image/x-icon": "ico",
};

/** Downloads an image the editor asked the server to fetch (data:, blob: or http(s) URL). */
async function fetchImage(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0]!.trim();
  const fromUrl = /\.(png|jpe?g|gif|bmp|svg|webp|tiff?)(?:[?#]|$)/i.exec(url)?.[1];
  const ext = IMAGE_EXT[type] || fromUrl?.toLowerCase().replace("jpeg", "jpg") || "png";
  return { data: new Uint8Array(await res.arrayBuffer()), ext };
}

/** deleteIndex: null or -1 means keep every stored edit */
function validIndex(index: unknown) {
  return typeof index === "number" && index >= 0 ? index : null;
}

function getUrl(data: Uint8Array, type?: string) {
  const blob = new Blob([data as Uint8Array<ArrayBuffer>], {
    type: type || "application/octet-stream",
  });
  return URL.createObjectURL(blob);
}

type ExportIntent = "print" | "download" | "save";

const MIME_TYPES: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pdf: "application/pdf",
};

function mimeType(ext: string) {
  return MIME_TYPES[ext] ?? "application/octet-stream";
}

export class EditorServer {
  private id = "";
  private socket: MockSocket | null = null;
  private sessionId: string = "session-id";
  private user: User = {
    id: "uid",
    name: "Me",
  };
  private client = {
    buildVersion: "9.3.0",
    buildNumber: 8,
  };
  private participants: Participant[] = [];
  private syncChangesIndex = 0;
  private loadPromise: Promise<void> | null = null;
  private openVersion = 0;

  private file: File | null = null;
  private fileType: string = "docx";
  private title: string = "";
  private fsMap: Map<string, Uint8Array> = new Map();
  private urlsMap: Map<string, string> = new Map();
  /** Edits made since the document was opened, as the editor sent them */
  private changes: string[] = [];
  /** A replayed log at least this long is folded into Editor.bin on open */
  checkpointAfter = 300;
  /** Bumped whenever `changes` changes */
  private changesVersion = 0;
  /**
   * The checkpoint being taken, then the Editor.bin it produced. Edits refer
   * to the ids the editor gave the document's objects when it loaded it, so
   * the new Editor.bin only becomes the base after that editor is gone and
   * only if it sent no edit since (commitCheckpoint).
   */
  private checkpoint: { id: string; version: number; bin?: Uint8Array } | null = null;
  /** Called after the whole draft was written: it is now stored under `id` */
  onDraftStored: ((id: string) => void) | null = null;
  /** Called on every edit of a document that is (being) stored as a draft */
  onEdited: ((id: string) => void) | null = null;
  /** Called when a checkpoint's Editor.bin is ready: rebuild the editor */
  onCheckpointReady: (() => void) | null = null;
  /** A draft write failed: the stored draft is behind and is rewritten whole */
  private needsRepair = false;
  /**
   * The document is stored as a draft (or its first write is queued). A
   * document is stored on its first edit: one never edited takes no space.
   */
  private stored = false;
  /** Drafts whose queued whole-draft write has not read their state yet */
  private wholeWritePending = new Set<string>();
  /**
   * The previous document's last state, kept when another document is
   * opened: its queued writes (and their repair) can still complete.
   */
  private retired: { id: string; state: DraftState } | null = null;
  /**
   * Names the current Editor.bin. Stored edits belong to one base: an edit
   * write is refused unless the stored draft has the same base (after a
   * checkpoint whose write failed, it still has the old one).
   */
  private base = "";
  /** Where the user was in the document (view-position.ts); kept with the draft */
  private view: unknown = null;
  /** Counts the edits made to the document (stored with the draft) */
  private revision = 0;
  /** The last save to a file */
  private saved: SavedRevision | null = null;
  /** Where the document is saved (see save.ts) */
  private location: DocumentLocation | null = null;
  /** The file it was opened from (kept with the draft, see open-file.ts) */
  private source: FileSource | null = null;
  /**
   * The editor version the document is edited with (versions.ts): its
   * editor pages and its x2t build. A draft keeps the version that recorded
   * its edits.
   */
  private editorVersion: EditorVersion = getActiveEditorVersion();
  /**
   * Set when opening a file continued its draft, for the editor page to
   * tell the user (see open-file.ts); read once.
   */
  openNotice: { kind: "continued" | "file-changed"; name: string } | null = null;
  /**
   * Saves the document to a file (save.ts). Without one, saving downloads
   * the file as before.
   */
  saveHandler: ((request: SaveRequest) => Promise<SaveResult>) | null = null;
  /** Called when the save state changes (a save finished, or an edit after one) */
  onSaveStateChange: (() => void) | null = null;
  /** Write the document and its edits to IndexedDB, so it survives a reload */
  private persist = typeof indexedDB !== "undefined";

  private downloadId: string = "";
  private downloadParts: Uint8Array[] = [];

  private options: ServerOptions = {};

  constructor(options: ServerOptions = {}) {
    this.options = options;
    this.send = this.send.bind(this);
    this.handleConnect = this.handleConnect.bind(this);
    this.handleMessage = this.handleMessage.bind(this);
  }

  /**
   * Makes `id` the current document, with no edits yet. The edits, flags and
   * checkpoint belong to a document, so they change together with its id
   * (an editor that connects while the new document loads must not replay
   * the previous one's edits).
   */
  private switchDocument(id: string, version: EditorVersion) {
    if (this.persist && this.stored && this.id && this.id !== id) {
      this.retired = { id: this.id, state: this.liveDraftState() };
    }
    this.id = id;
    this.editorVersion = version;
    setActiveEditorVersion(version);
    converter.use(version.x2t);
    this.changes = [];
    this.changesVersion++;
    this.checkpoint = null;
    this.needsRepair = false;
    this.stored = false;
    this.view = null;
    this.revision = 0;
    this.saved = null;
    this.location = null;
    this.source = null;
  }

  private beginOpen(signal?: AbortSignal) {
    signal?.throwIfAborted();
    const version = ++this.openVersion;
    return () => {
      signal?.throwIfAborted();
      if (version !== this.openVersion) {
        throw new DOMException("A newer document is being opened", "AbortError");
      }
    };
  }

  async open(
    file: File,
    {
      fileType, fileName, signal, handle,
    }: {
      fileType?: string;
      fileName?: string;
      signal?: AbortSignal;
      /** The file's handle, if it was opened from one: saving writes back to it */
      handle?: FileSystemFileHandle;
    } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || file.name;
    const resolvedFileType = fileType || getFileExt(file.name) || "docx";
    const documentType = getDocumentType(resolvedFileType);
    const id = randomId();
    const version = getPreferredEditorVersion();
    const buffer = await file.arrayBuffer();
    assertCurrent();

    // Cancellable callers commit the session only after reading and conversion
    // finish. Leaving the launch page therefore preserves the previous session.
    let prepared: Awaited<ReturnType<EditorServer["prepareDocument"]>> | null = null;
    if (signal) {
      // Converted by the x2t of the version it will be edited with
      converter.use(version.x2t);
      try {
        prepared = await this.prepareDocument(buffer, resolvedFileType, assertCurrent);
        assertCurrent();
      } catch (error) {
        // Not opened: the current document's x2t again
        converter.use(this.editorVersion.x2t);
        throw error;
      }
    }
    this.switchDocument(id, version);
    this.fileType = resolvedFileType;
    this.file = file;
    this.title = title;
    this.location = handle ? localLocation(handle, file) : null;
    this.source = { name: file.name, version: fileVersion(file) };
    if (prepared) {
      this.replaceDocumentData(prepared);
      this.loadPromise = null;
    } else {
      this.loadPromise = this.loadDocument(buffer, resolvedFileType, assertCurrent);
    }

    return {
      id: this.id,
      documentType,
    };
  }

  async openNew(
    fileType = "docx",
    { signal }: { signal?: AbortSignal } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const documentType = getDocumentType(fileType);

    const blankFile = blankDocumentFiles[documentType];
    if (!blankFile) {
      throw new Error(`Cannot create a blank ${documentType} document`);
    }
    const response = await fetch(blankFile, { signal });
    if (!response.ok) {
      throw new Error(`Failed to load blank ${fileType} document`);
    }
    const binData = new Uint8Array(await response.arrayBuffer());
    assertCurrent();

    this.switchDocument(randomId(), getPreferredEditorVersion());
    this.fileType = fileType;
    this.title = "New Document";
    this.file = null;
    this.loadPromise = null;
    this.replaceDocumentData({ output: binData, media: {} });

    return {
      id: this.id,
      documentType: documentType,
    };
  }

  async openUrl(
    url: string,
    {
      fileType,
      fileName,
      signal,
      loader = (url: string) => fetch(url, { signal }).then((res) => res.arrayBuffer()),
    }: {
      fileType?: string;
      fileName?: string;
      signal?: AbortSignal;
      loader?: (url: string) => Promise<ArrayBuffer>;
    } = {},
  ) {
    const assertCurrent = this.beginOpen(signal);
    const title = fileName || getFileNameFromUrl(url) || "Document";
    this.switchDocument(randomId(), getPreferredEditorVersion());
    this.fileType =
      normalizeFileType(fileType) || normalizeFileType(getFileExt(title)) || "docx";
    const documentType = getDocumentType(this.fileType);
    this.title = title;
    this.loadPromise = this.loadDocument(() => loader(url), this.fileType, assertCurrent);

    return {
      id: this.id,
      documentType,
    };
  }

  getDocument() {
    if (!this.id) {
      throw new Error("Document is not initialized");
    }

    return {
      fileType: this.fileType,
      key: this.id,
      title: this.title,
      url: "/" + this.id,
    };
  }

  hasDocument() {
    return Boolean(this.id);
  }

  getUser() {
    const name = this.options.getState?.().name.trim();
    return {
      ...this.user,
      name: name || "Me",
    };
  }

  private loadDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    const loading = this.prepareDocument(buffer, fileType, assertCurrent).then((data) => {
      assertCurrent();
      this.replaceDocumentData(data);
    });
    // Keep the rejection observable by the editor's auth handler, without an
    // unhandled rejection if this load is superseded before an editor connects.
    void loading.catch(() => {});
    return loading;
  }

  private async prepareDocument(
    buffer: ArrayBuffer | (() => Promise<ArrayBuffer>),
    fileType: string,
    assertCurrent: () => void,
  ) {
    if (typeof buffer == "function") {
      buffer = await buffer();
    }
    assertCurrent();

    let output: Uint8Array | null = null;
    let media: { [key: string]: Uint8Array } = {};

    if (fileType == "pdf") {
      output = new Uint8Array(buffer);
    } else {
      const result = await converter.convert({
        data: buffer,
        fileFrom: "doc." + fileType,
        fileTo: "Editor.bin",
      });
      output = result.output;
      media = result.media;
    }
    assertCurrent();

    if (!output) {
      throw new Error("Failed to convert file");
    }

    return { output, media };
  }

  private replaceDocumentData({ output, media }: {
    output: Uint8Array;
    media: Record<string, Uint8Array>;
  }) {
    this.urlsMap.forEach((url) => URL.revokeObjectURL(url));
    this.urlsMap.clear();
    // A new Map: a retired draft state may still hold the previous one
    this.fsMap = new Map();
    this.changes = [];
    this.changesVersion++;
    this.checkpoint = null;
    this.needsRepair = false;
    this.stored = false;
    this.base = randomId();
    this.fsMap.set("Editor.bin", output);
    this.urlsMap.set("Editor.bin", getUrl(output));
    for (const name in media) {
      this.fsMap.set("media/" + name, media[name]!);
      this.urlsMap.set("media/" + name, getUrl(media[name]!));
    }
  }

  private liveDraftState(): DraftState {
    return {
      title: this.title,
      fileType: this.fileType,
      base: this.base,
      view: this.view ?? undefined,
      revision: this.revision,
      saved: this.saved ?? undefined,
      location: this.location ?? undefined,
      source: this.source ?? undefined,
      editorVersion: this.editorVersion.id,
      files: new Map(this.fsMap),
      changes: this.changes.slice(),
    };
  }

  /**
   * The draft's state when a write runs: the current document's, or the
   * last state of the document open before it (its queued writes complete
   * after another document is opened).
   */
  private draftState(id: string): DraftState | null {
    if (this.id === id) return this.liveDraftState();
    return this.retired?.id === id ? this.retired.state : null;
  }

  /**
   * Writes the whole draft (document, media, edits) as it is when the write
   * runs. A write still waiting in the queue already covers later calls.
   */
  private writeWholeDraft(id = this.id) {
    if (!this.persist || this.wholeWritePending.has(id)) return;
    this.wholeWritePending.add(id);
    writeDraft(id, () => {
      this.wholeWritePending.delete(id);
      return this.draftState(id);
    }).then(
      (written) => {
        if (this.id !== id || !written) return;
        if (!this.wholeWritePending.has(id)) this.needsRepair = false;
        this.onDraftStored?.(id);
      },
      (error) => {
        console.warn("[drafts] could not store the document", error);
        // It may have failed before reading the state
        this.wholeWritePending.delete(id);
        if (this.id === id) this.needsRepair = true;
      },
    );
  }

  private saveDraft() {
    this.writeWholeDraft();
  }

  /**
   * A write failed, so later edit writes are refused and the stored draft
   * keeps an older but consistent state: rewrite it whole from memory. If
   * that fails too (e.g. storage is full), the next edit tries again.
   */
  private repairDraft(id: string) {
    if (this.id === id) {
      this.needsRepair = true;
    } else if (this.retired?.id !== id) {
      return;
    }
    this.writeWholeDraft(id);
  }

  /**
   * Reopens a stored draft: the document as opened plus its edits, which the
   * editor replays on connect. Returns null when there is no such draft.
   */
  async openDraft(id: string, { signal }: { signal?: AbortSignal } = {}) {
    // Still in memory (back/forward within the app, or a rebuilt editor). A
    // document that is still loading keeps loading: "auth" waits for it.
    if (this.id === id) {
      return { id, documentType: getDocumentType(this.fileType), changes: this.changes.length };
    }
    const assertCurrent = this.beginOpen(signal);
    const draft = await loadDraft(id).catch((error) => {
      console.warn("[drafts] could not read draft", id, error);
      return null;
    });
    assertCurrent();
    if (!draft) return null;

    // Another version chosen in the settings: from the last Ctrl+S's file,
    // when there are no edits since (edits need the version that recorded them)
    const chosen = getPreferredEditorVersion();
    if (
      chosen.id !== getEditorVersion(draft.meta.editorVersion).id &&
      draft.meta.snapshot &&
      draft.snapshot &&
      draft.meta.snapshot.revision === (draft.meta.revision ?? 0)
    ) {
      try {
        return await this.openSnapshot(id, draft, chosen, assertCurrent);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") throw error;
        console.warn("[drafts] could not open the draft with", chosen.id, error);
      }
    }

    // Edits are replayed by the editor version that recorded them
    this.switchDocument(id, getEditorVersion(draft.meta.editorVersion));
    this.urlsMap.forEach((url) => URL.revokeObjectURL(url));
    this.urlsMap.clear();
    this.fsMap = draft.files;
    for (const [path, data] of draft.files) this.urlsMap.set(path, getUrl(data));
    this.title = draft.meta.title;
    this.fileType = draft.meta.fileType;
    this.file = null;
    this.loadPromise = null;
    this.changes = draft.changes;
    this.base = draft.meta.base;
    this.view = draft.meta.view ?? null;
    this.revision = draft.meta.revision ?? 0;
    this.saved = draft.meta.saved ?? null;
    this.location = draft.meta.location ?? null;
    this.source = draft.meta.source ?? null;
    this.stored = true;
    return {
      id,
      documentType: getDocumentType(this.fileType),
      changes: this.changes.length,
    };
  }

  /**
   * Opens draft `id` from its snapshot with `version`: the same document
   * (title, location, saved state), converted again, with no edits to
   * replay. The draft is rewritten with the new version right away.
   */
  private async openSnapshot(
    id: string,
    draft: DraftData,
    version: EditorVersion,
    assertCurrent: () => void,
  ) {
    const { meta } = draft;
    converter.use(version.x2t);
    let prepared: Awaited<ReturnType<EditorServer["prepareDocument"]>>;
    try {
      prepared = await this.prepareDocument(await draft.snapshot!.arrayBuffer(), meta.snapshot!.ext, assertCurrent);
      assertCurrent();
    } catch (error) {
      // Not opened: the current document's x2t again
      converter.use(this.editorVersion.x2t);
      throw error;
    }
    this.switchDocument(id, version);
    this.title = meta.title;
    this.fileType = meta.fileType;
    this.file = null;
    this.loadPromise = null;
    this.replaceDocumentData(prepared);
    this.revision = meta.revision ?? 0;
    this.saved = meta.saved ?? null;
    this.location = meta.location ?? null;
    this.source = meta.source ?? null;
    // The draft's position is in the document the other version loaded
    this.view = null;
    this.stored = true;
    this.writeWholeDraft(id);
    return { id, documentType: getDocumentType(this.fileType), changes: 0 };
  }

  /** The current document's draft id, once it is stored (or its first write is queued) */
  getStoredDraftId() {
    return this.persist && this.stored ? this.id : null;
  }

  /** Whether the document has edits not saved to a file, and where it is saved. */
  getSaveState() {
    return {
      unsaved: hasUnsavedEdits({ revision: this.revision, saved: this.saved ?? undefined }),
      location: this.location,
    };
  }

  /** The editor version of the current document (versions.ts). */
  getEditorVersion() {
    return this.editorVersion;
  }

  /** Where the user was in the current document, if known. */
  getView() {
    return this.view;
  }

  /**
   * Remembers where the user is. Stored with the draft: right away if it is
   * stored, otherwise with its first write (a document never edited keeps
   * the position only while it is open).
   */
  setView(view: unknown) {
    if (JSON.stringify(view) === JSON.stringify(this.view)) return;
    this.view = view;
    if (!this.persist || !this.stored) return;
    saveDraftView(this.id, view).catch((error) =>
      console.warn("[drafts] could not store the position", error),
    );
  }

  /** Continues the current document under a new id (e.g. it is open in another tab). */
  forkDraft() {
    this.id = randomId();
    // An edited document is stored as the copy right away: after a
    // checkpoint its edits are in Editor.bin, not in `changes`.
    if (this.stored) this.saveDraft();
    return this.id;
  }

  /**
   * Drops the edits from `deleteIndex` on (numbered as the editor numbers
   * them) and appends `changes`.
   */
  private applyChanges(deleteIndex: number | null, changes: string[]) {
    const start = deleteIndex === null ? this.changes.length : Math.min(deleteIndex, this.changes.length);
    if (start === this.changes.length && !changes.length) return;
    this.changesVersion++;
    this.changes.length = start;
    this.changes.push(...changes);
    const wasSaved = !this.getSaveState().unsaved;
    if (!(wasSaved && changes.length && changes.length <= 4 && isBookkeepingBatch(changes))) {
      this.revision++;
      if (wasSaved) this.onSaveStateChange?.();
    }
    if (!this.persist) return;
    const id = this.id;
    this.onEdited?.(id);
    if (!this.stored) {
      // First edit: store the document with it
      this.stored = true;
      this.writeWholeDraft(id);
      return;
    }
    if (this.needsRepair) {
      this.repairDraft(id);
      return;
    }
    writeDraftChanges(id, this.base, start, changes, this.revision).catch((error) => {
      console.warn("[drafts] could not store edits", error);
      this.repairDraft(id);
    });
  }

  /** Whether the opened draft's edits should be folded into Editor.bin now. */
  shouldCheckpoint() {
    return (
      this.persist &&
      !this.checkpoint &&
      this.changes.length >= this.checkpointAfter &&
      isEditorBin(this.fsMap.get("Editor.bin") ?? new Uint8Array())
    );
  }

  /**
   * The editor is about to save its document (Editor.bin) for a checkpoint:
   * call right before asking it, while it holds every edit and nothing else.
   */
  beginCheckpoint() {
    this.checkpoint = { id: this.id, version: this.changesVersion };
  }

  private isCurrentCheckpoint() {
    const checkpoint = this.checkpoint;
    return Boolean(
      checkpoint && checkpoint.id === this.id && checkpoint.version === this.changesVersion,
    );
  }

  /** Keeps the editor's Editor.bin until the editor is rebuilt. */
  private finishCheckpoint(bin: Uint8Array) {
    if (!this.isCurrentCheckpoint() || !isEditorBin(bin)) {
      console.warn("[drafts] checkpoint skipped: edits arrived or no Editor.bin");
      this.checkpoint = null;
      return false;
    }
    this.checkpoint!.bin = bin;
    setTimeout(() => this.onCheckpointReady?.(), 0);
    return true;
  }

  /**
   * Call once the editor that produced the checkpoint is destroyed (it can
   * send no more edits): makes its Editor.bin the base and empties the log,
   * unless an edit arrived since. Returns whether it did.
   */
  commitCheckpoint() {
    const bin = this.checkpoint?.bin;
    const current = this.isCurrentCheckpoint();
    this.checkpoint = null;
    if (!bin || !current) return false;
    const url = this.urlsMap.get("Editor.bin");
    if (url) URL.revokeObjectURL(url);
    // A new Map: a queued write may still hold the old one
    this.fsMap = new Map(this.fsMap);
    this.fsMap.set("Editor.bin", bin);
    this.urlsMap.set("Editor.bin", getUrl(bin));
    console.info(`[drafts] checkpoint: ${this.changes.length} edits folded into Editor.bin`);
    this.changes = [];
    this.changesVersion++;
    // Edits made from now on refer to the new Editor.bin
    this.base = randomId();
    this.saveDraft();
    return true;
  }

  /** Set by the editor patch right before an image download (sent as PDF). */
  private pendingImageExport: ImageExportFormat | null = null;

  expectImageExport(format: ImageExportFormat) {
    this.pendingImageExport = format;
  }

  /** When the editor patch saw a print start (its PDF export follows). */
  private pendingPrintAt = 0;
  /** When the editor patch saw a download start (File → Download as) */
  private pendingDownloadAt = 0;
  /** The last printed PDF, released when the next one is made. */
  private printUrl: string | null = null;

  expectPrint() {
    this.pendingPrintAt = Date.now();
  }

  expectDownload() {
    this.pendingDownloadAt = Date.now();
  }

  /**
   * What the export being received is for, read when its first part arrives:
   * the editor sends large exports in parts, and only the last one starts the
   * conversion.
   */
  private downloadJob: { intent: ExportIntent; imageExport: ImageExportFormat | null } = {
    intent: "download",
    imageExport: null,
  };

  /**
   * What an export is for. Print and File → Download as are marked by the
   * editor patches (print.ts); any other export of the document is a save
   * (Ctrl+S, the Save button: sdkjs calls its own save function, which
   * can't be patched, and sends the same request as a download).
   */
  private startDownloadJob(isPdf: boolean, isPdfSave: boolean, command: string) {
    // A mark whose export never reached the server (e.g. an error in the
    // editor) must not change what a later export is for.
    const now = Date.now();
    const intent: ExportIntent =
      isPdf && now - this.pendingPrintAt < 60_000
        ? "print"
        : now - this.pendingDownloadAt < 60_000
          ? "download"
          : command === "save" || command === "savefromorigin"
            ? "save"
            : "download";
    this.downloadJob = {
      intent,
      imageExport: isPdf && !isPdfSave && intent === "download" ? this.pendingImageExport : null,
    };
    this.pendingPrintAt = 0;
    this.pendingDownloadAt = 0;
    this.pendingImageExport = null;
  }

  /**
   * Saves the produced file (`data`) through the save handler; the request
   * starts before the file is ready, so that a permission prompt can still
   * use the key press that asked to save.
   */
  private startSave(name: string, ext: string, data: Promise<Uint8Array | null>) {
    const handler = this.saveHandler!;
    const id = this.id;
    const revision = this.revision;
    const location = this.location;
    // Kept with the draft, saved to a file or not: it can be opened with
    // another editor version (openDraft)
    if (this.persist) {
      void data.then((bytes) => {
        if (!bytes || !revision) return;
        saveDraftSnapshot(id, { revision, ext }, bytes).catch((error) =>
          console.warn("[drafts] could not store the snapshot", error),
        );
      });
    }
    // One save at a time: a second Ctrl+S while the first asks where to save
    // goes to the place the first one picked, not to a second picker.
    this.saveQueue = this.saveQueue.then(() =>
      handler({
        name,
        ext,
        data: data.then((bytes) => (bytes ? new Blob([new Uint8Array(bytes)], { type: mimeType(ext) }) : null)),
        location: this.id === id ? this.location : location,
      }).then(
        (saved) => {
          if (saved) this.markSaved(id, revision, saved);
        },
        (error) => console.warn("[save] could not save", error),
      ),
    );
  }

  private saveQueue: Promise<void> = Promise.resolve();

  /**
   * Gives the document a new name, in the editor too: its title (header,
   * and the name its later exports ask for) changes with a "meta" message,
   * as DocumentServer sends after a rename.
   */
  private rename(title: string) {
    this.title = title;
    // A .doc saved as .docx: the same kind of document, a new format
    const ext = extensionOf(title);
    if (ext && getDocumentType(ext) === getDocumentType(this.fileType)) this.fileType = ext;
    this.send({ type: "meta", messages: { title } });
    return { title, fileType: this.fileType };
  }

  /** Records that `revision` of document `id` was saved to `location`. */
  private markSaved(id: string, revision: number, location: DocumentLocation) {
    const saved = { revision, at: Date.now() };
    let renamed: { title: string; fileType: string } | undefined;
    if (this.id === id) {
      this.saved = saved;
      this.location = location;
      // Saved under another name (save as): the document takes that name
      if (location.name !== this.title) {
        renamed = this.rename(location.name);
      }
      this.onSaveStateChange?.();
    }
    if (this.persist && (this.id !== id || this.stored)) {
      markDraftSaved(id, saved, location, renamed).catch((error) => {
        console.warn("[drafts] could not record the save", error);
      });
    }
  }

  /** A URL the editor's print frame can load (same origin as the editor). */
  private makePrintUrl(pdf: Uint8Array) {
    if (this.printUrl) URL.revokeObjectURL(this.printUrl);
    this.printUrl = URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }));
    return this.printUrl;
  }

  /** Rasterizes a PDF with x2t: one image for a single page, else a zip. */
  private async pdfToImages(pdf: Uint8Array, { format, ext }: ImageExportFormat) {
    const convert = (fileTo: string, formatTo: number, first: boolean) =>
      converter.convert({
        data: pdf.slice().buffer,
        fileFrom: "from.pdf",
        fileTo,
        formatTo,
        thumbnail: { format, aspect: 2, first },
      });
    const zip = (await convert("doc.zip", AvsFileType.AVS_FILE_IMAGE, false)).output;
    if (!zip || !countZipEntries(zip)) return null;
    if (countZipEntries(zip) > 1) return { output: zip, ext: "zip" };
    const single = {
      png: AvsFileType.AVS_FILE_IMAGE_PNG,
      jpg: AvsFileType.AVS_FILE_IMAGE_JPG,
      bmp: AvsFileType.AVS_FILE_IMAGE_BMP,
      gif: AvsFileType.AVS_FILE_IMAGE_GIF,
    }[ext];
    const image = (await convert("doc." + ext, single, true)).output;
    return image?.length ? { output: image, ext } : { output: zip, ext: "zip" };
  }

  private async handleImageUrls(urls: string[]) {
    const stamp = Date.now();
    const results = await Promise.all(
      urls.map(async (url, i) => {
        try {
          const { data, ext } = await fetchImage(url);
          const name = `img_${stamp}_${i}.${ext}`;
          return { path: "media/" + name, url: this.addMedia(name, data) };
        } catch (error) {
          // Typically a cross-origin URL without CORS headers.
          console.warn("[server] could not fetch image", url.slice(0, 120), error);
          return { path: "error", url: "error" };
        }
      }),
    );
    this.send({
      type: "documentOpen",
      data: { type: "imgurls", status: "ok", data: { urls: results, error: 0 } },
    });
  }

  private addMedia(name: string, data: Uint8Array) {
    const pathname = "media/" + name;
    const url = getUrl(data);
    this.fsMap.set(pathname, data);
    this.urlsMap.set(pathname, url);
    // Not stored yet: the first edit stores it together with the document
    if (!this.persist || !this.stored) return url;
    if (this.needsRepair) {
      this.repairDraft(this.id);
    } else {
      const id = this.id;
      addDraftFile(id, pathname, data).catch((error) => {
        console.warn("[drafts] could not store media", pathname, error);
        this.repairDraft(id);
      });
    }
    return url;
  }

  setClient(info: Partial<typeof this.client>) {
    this.client = {
      ...this.client,
      ...info,
    };
  }

  handleConnect({ socket }: { socket: MockSocket }) {
    console.log("connect: ", socket);

    this.socket = socket;
    this.user = this.getUser();
    const { send, sessionId, client } = this;

    this.participants = [
      {
        connectionId: this.sessionId,
        encrypted: false,
        id: this.user.id,
        idOriginal: this.user.id,
        indexUser: 1,
        isCloseCoAuthoring: false,
        isLiveViewer: false,
        username: this.user.name,
        view: false,
      },
    ];

    socket.server.on("message", this.handleMessage);

    send({
      maxPayload: 100000000,
      pingInterval: 25000,
      pingTimeout: 20000,
      sid: sessionId,
      upgrades: [],
    });

    send({
      type: "license",
      license: {
        type: 3,
        buildNumber: client.buildNumber,
        buildVersion: client.buildVersion,
        light: false,
        mode: 0,
        rights: 1,
        protectionSupport: true,
        isAnonymousSupport: true,
        liveViewerSupport: true,
        branding: false,
        customization: true,
        advancedApi: false,
      },
    });
  }

  handleDisconnect({ socket }: { socket: MockSocket }) {
    console.log("disconnect: ", socket);
    this.socket = null;
  }

  send(...msg: unknown[]) {
    if (!this.socket) {
      console.error("Socket is not connected");
      return;
    }
    console.log("[ws] >> ", ...msg);
    this.socket.server.emit("message", ...msg);
  }

  async handleMessage(msg: Record<string, string>, ...args: unknown[]) {
    console.log("[ws] << ", msg, args);

    const { send, sessionId, participants, user, client } = this;
    const type =
      typeof msg === "object" && msg && "type" in msg ? msg.type : null;
    switch (type) {
      case "auth": {
        // The document may still be loading (opened from a URL or a file):
        // its edits, and the reply, follow once it is in place.
        let loaded = true;
        try {
          if (this.loadPromise) await this.loadPromise;
        } catch (err) {
          console.error(err);
          loaded = false;
        }
        // A checkpoint belongs to the editor that took it
        if (!this.checkpoint?.bin) this.checkpoint = null;
        // Edits to replay on the opened document, one entry per edit, in
        // DocumentServer's format; the editor applies them after "auth".
        const time = Date.now();
        send({
          type: "authChanges",
          changes: (loaded ? this.changes : []).map((change) => ({
            docid: this.id,
            change: JSON.stringify(change),
            time,
            user: user.id + "1",
            useridoriginal: user.id,
          })),
        });
        send({
          type: "auth",
          result: 1,
          sessionId: sessionId,
          participants: participants,
          locks: [],
          indexUser: 1,
          buildVersion: client.buildVersion || "9.3.0",
          buildNumber: client.buildNumber || 9,
          licenseType: 3,
          editorType: 2,
          mode: "edit",
          permissions: {
            comment: true,
            chat: true,
            download: true,
            edit: true,
            fillForms: false,
            modifyFilter: true,
            protect: true,
            print: true,
            review: false,
            copy: true,
          },
        });
        send({
          type: "documentOpen",
          data: {
            type: "open",
            status: "ok",
            // TODO: send an error message when loading failed
            data: loaded ? { ...Object.fromEntries(this.urlsMap) } : { "Editor.bin": "" },
          },
        });
        break;
      }
      case "openDocument": {
        // Editor asks the "server" to download external images (pasted HTML,
        // Api.CreateImage with a URL, …) and store them as document media.
        const message = (msg as unknown as { message?: { c?: string; data?: unknown } })
          .message;
        if (message?.c === "imgurls" && Array.isArray(message.data)) {
          void this.handleImageUrls(message.data as string[]);
        }
        break;
      }
      case "rpc": {
        const rpc = msg as unknown as {
          responseKey: number;
          data?: { type?: string; data?: string[] };
        };
        if (rpc.data?.type === "pathurls") {
          send({
            type: "rpc",
            responseKey: rpc.responseKey,
            data: {
              status: "ok",
              data: (rpc.data.data || []).map((path) => this.urlsMap.get(path) || path),
            },
          });
        }
        break;
      }
      case "isSaveLock":
        send({
          type: "saveLock",
          saveLock: false,
        });
        break;
      case "saveChanges": {
        const save = msg as unknown as {
          changes: unknown;
          startSaveChanges?: boolean;
          endSaveChanges?: boolean;
          deleteIndex?: number | null;
        };
        try {
          this.applyChanges(
            save.startSaveChanges ? validIndex(save.deleteIndex) : null,
            parseChanges(save.changes),
          );
        } catch (error) {
          console.error("[drafts] could not read edits", error);
        }
        // A large save comes in parts (websocketMaxPayloadSize, 1.5 MB by
        // default): the editor sends the next part only after
        // "savePartChanges". Answering a part with "unSaveLock" ends the
        // save, and the rest of the edits never arrive.
        if (save.endSaveChanges === false) {
          send({ type: "savePartChanges", changesIndex: -1, syncChangesIndex: -1 });
          break;
        }
        send({
          type: "unSaveLock",
          index: -1,
          syncChangesIndex: ++this.syncChangesIndex,
          time: +new Date(),
        });
        break;
      }
      case "unLockDocument": {
        const index = validIndex((msg as unknown as { deleteIndex?: number | null }).deleteIndex);
        if (index !== null) this.applyChanges(index, []);
        break;
      }
      case "getLock":
        send({
          type: "getLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        send({
          type: "releaseLock",
          locks: {
            [msg.block]: {
              time: +new Date(),
              user: user?.id,
              block: msg.block,
            },
          },
        });
        break;
    }
  }

  /**
   * The editor posts one of:
   * - a PDF, when the document is already one
   * - edits to an opened PDF (savefromorigin), applied to the original file
   * - Editor.bin, which x2t lays out itself
   * - a renderer stream of the laid-out pages, converted together with the
   *   document's Editor.bin
   */
  private async exportPdf(
    input: Uint8Array,
    { noBase64, fromOrigin }: { noBase64: boolean; fromOrigin: boolean },
  ): Promise<Uint8Array | null> {
    if (isPdfData(input)) return input;

    const media = Object.fromEntries(this.fsMap);
    // An opened PDF keeps the PDF itself as Editor.bin
    const original = this.fsMap.get("Editor.bin");
    let result;
    if (fromOrigin && original && isPdfData(original)) {
      // Same layout as DocumentServer: origin.pdf plus changes/changes0.json
      result = await converter.convert({
        data: original.slice().buffer,
        fileFrom: "origin.pdf",
        fileTo: "output.pdf",
        formatTo: AvsFileType.AVS_FILE_CROSSPLATFORM_PDF,
        media,
        fonts: await getExportFonts(input),
        noBase64,
        changes: input,
      });
    } else if (isEditorBin(input)) {
      result = await converter.convert({
        data: input.slice().buffer,
        fileFrom: "from.bin",
        fileTo: "doc.pdf",
        formatTo: AvsFileType.AVS_FILE_CROSSPLATFORM_PDF,
        media,
        fonts: await getExportFonts(input),
      });
    } else {
      const editorBin = this.fsMap.get("Editor.bin");
      if (!editorBin || !isEditorBin(editorBin)) {
        console.error("[server] PDF export is not supported for this document");
        return null;
      }
      const mediaPaths = new Map(
        [...this.urlsMap].map(([path, url]) => [url, path]),
      );
      result = await converter.convert({
        data: editorBin.slice().buffer,
        fileFrom: "output.bin",
        fileTo: "output.pdf",
        media,
        fonts: await getExportFonts(input),
        pdfBin: replaceBlobUrls(input, mediaPaths),
        noBase64,
      });
    }

    if (!result.output || !isPdfData(result.output)) {
      console.error("[server] x2t did not produce a PDF");
      return null;
    }
    return result.output;
  }

  async handleRequest(req: Request) {
    const u = new URL(req.url);

    // Device fonts and the font list thumbnails that include them
    const localFont = await handleLocalFontRequest(req);
    if (localFont) return localFont;

    const { id: key, send } = this;
    // console.log("[msg] server: ", u, key);

    if (u.pathname.endsWith("/downloadas/" + key)) {
      const cmd = JSON.parse(u.searchParams.get("cmd") || "{}");
      const buffer = await req.arrayBuffer();

      console.log("downloadAs -> ", cmd, buffer);

      // Saving an opened PDF yields a PDF, even when the editor names another
      // format (its Save button asks for docx)
      const isPdfSave = cmd.c === "savefromorigin" && cmd.format === "pdf";
      const fileTo = isPdfSave ? "doc.pdf" : "doc." + cmd.title.split(".").pop();
      const fileName = isPdfSave
        ? cmd.title.replace(/\.[^.]*$/, "") + ".pdf"
        : cmd.title;
      const formatTo = cmd.outputformat;

      const fromOrigin = cmd.c === "savefromorigin";
      if (cmd.savetype === AscSaveTypes.PartStart || cmd.savetype === AscSaveTypes.CompleteAll) {
        this.startDownloadJob(fileTo.endsWith(".pdf"), isPdfSave, cmd.c);
      }
      // An image download that the editor patch turned into a PDF download
      const { intent, imageExport } = this.downloadJob;
      const print = intent === "print";
      let downloadName = fileName;
      // A checkpoint: keep the editor's Editor.bin instead of downloading
      const isCheckpoint = this.checkpoint !== null && !this.checkpoint.bin && !fileTo.endsWith(".pdf");
      const download = async (): Promise<{ status: string; url?: string }> => {
        const input = mergeBuffers(this.downloadParts);
        if (isCheckpoint) {
          return { status: this.finishCheckpoint(input) ? "ok" : "error" };
        }
        let resolveSave: ((output: Uint8Array | null) => void) | null = null;
        if (intent === "save" && this.saveHandler) {
          const ext = extensionOf(fileTo);
          this.startSave(
            withExtension(fileName, ext),
            ext,
            new Promise((resolve) => (resolveSave = resolve)),
          );
        }
        let output: Uint8Array | null;
        try {
          if (fileTo.endsWith(".pdf")) {
            output = await this.exportPdf(input, {
              // Missing means base64, as in older editors
              noBase64: cmd.nobase64 === true,
              fromOrigin,
            });
            // Printing: the editor loads the PDF into its print frame
            if (print) {
              if (!output) return { status: "error" };
              return { status: "ok", url: this.makePrintUrl(output) };
            }
            if (output && imageExport) {
              const images = await this.pdfToImages(output, imageExport);
              output = images?.output ?? null;
              if (images) downloadName = fileName.replace(/\.[^.]*$/, "") + "." + images.ext;
            }
          } else {
            ({ output } = await converter.convert({
              data: input.buffer,
              fileFrom: cmd.format == "pdf" ? "from.pdf" : "from.bin",
              fileTo: fileTo,
              formatTo: formatTo,
              media: Object.fromEntries(this.fsMap),
            }));
          }
        } catch (error) {
          // The save handler waits for the file: tell it there is none
          (resolveSave as ((output: Uint8Array | null) => void) | null)?.(null);
          throw error;
        }
        // Saving: the save handler writes the file (or asks where to)
        if (resolveSave) {
          (resolveSave as (output: Uint8Array | null) => void)(output);
          return { status: output ? "ok" : "error" };
        }
        if (!output) {
          console.error("Conversion failed");
          // TODO: error message
          return { status: "error" };
        }
        const blob = new Blob([new Uint8Array(output)]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = downloadName || "test.docx";
        a.click();
        URL.revokeObjectURL(url);

        return { status: "ok" };
      };

      let result: { status: string; url?: string } = {
        status: "ok",
      };

      switch (cmd.savetype) {
        case AscSaveTypes.PartStart:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          break;
        case AscSaveTypes.Part:
          this.downloadParts.push(new Uint8Array(buffer));
          break;
        case AscSaveTypes.Complete:
          this.downloadParts.push(new Uint8Array(buffer));
          result = await download();
          this.downloadParts = [];
          break;
        case AscSaveTypes.CompleteAll:
          this.downloadId = "_" + Math.round(Math.random() * 1000);
          this.downloadParts = [new Uint8Array(buffer)];
          result = await download();
          this.downloadParts = [];
          break;
      }

      setTimeout(() => {
        send({
          type: "documentOpen",
          data: {
            // The editor only accepts a result whose type is the command it
            // sent: "save", or "savefromorigin" for an edited PDF
            type: cmd.c,
            status: result.status,
            // A download was made here already; a print needs the PDF's URL
            data: result.url ?? "data:,",
            filetype: fileTo.split(".").pop(),
          },
        });
      }, 100);

      return Response.json({
        status: result.status,
        type: "save",
        data: this.downloadId,
      });
    }

    if (u.pathname.endsWith("/upload/" + key)) {
      const buffer = await req.arrayBuffer();
      const data = new Uint8Array(buffer);
      const filename = Date.now() + ".png";
      const pathname = "media/" + filename;
      const url = this.addMedia(filename, data);
      return Response.json({ [pathname]: url });
    }

    if (u.pathname.endsWith("/plugins.json")) {
      const state = this.options.getState?.();
      if (state?.plugins == "none") {
        return Response.json(getPluginsData([]));
      }
      if (state?.plugins == "all") {
        return Response.json(getPluginsData(allPlugins));
      }
      return Response.json(getPluginsData(featuredPlugins));
    }

    return null;
  }
}
