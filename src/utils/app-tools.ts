/**
 * App-wide WebMCP tool: opening documents. Registered for the whole site
 * (also when no document is open); the document tools (office_read_document,
 * office_insert_content, …) appear once the editor has a document loaded.
 *
 * Kept light: editor modules are imported only when a tool runs.
 */
import { registerTools, toolError, toolText, type ModelContextTool, type ToolInput } from "./webmcp-context";

export type OpenDocumentInfo = { title: string; documentType: string };

// --- document lifecycle, reported by the editor page ------------------------

let current: OpenDocumentInfo | null = null;
let hasUnsavedChanges: () => boolean = () => false;
const readyListeners = new Set<(info: OpenDocumentInfo) => void>();

export function notifyDocumentReady(info: OpenDocumentInfo, unsaved: () => boolean) {
  current = info;
  hasUnsavedChanges = unsaved;
  readyListeners.forEach((listener) => listener(info));
}

export function notifyDocumentClosed() {
  current = null;
  hasUnsavedChanges = () => false;
}

function waitForDocument(timeoutMs: number) {
  return new Promise<OpenDocumentInfo>((resolve, reject) => {
    const timer = setTimeout(() => {
      readyListeners.delete(onReady);
      reject(new Error("The document did not finish loading in time"));
    }, timeoutMs);
    const onReady = (info: OpenDocumentInfo) => {
      clearTimeout(timer);
      readyListeners.delete(onReady);
      resolve(info);
    };
    readyListeners.add(onReady);
  });
}

// --- tool -------------------------------------------------------------------

type Navigate = (options: { to: string; search?: Record<string, string>; replace?: boolean }) => Promise<unknown>;

const NEW_TYPES = ["docx", "xlsx", "pptx"] as const;
const OPEN_TIMEOUT = 60_000;

function fileNameFromUrl(url: string) {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    return /\.[a-z0-9]{2,5}$/i.test(name) ? name : "";
  } catch {
    return "";
  }
}

export function createAppTools(navigate: Navigate): ModelContextTool[] {
  return [
    {
      name: "office_open_document",
      title: "Open or create a document",
      description:
        "Creates a new blank document (create: 'docx' text document, 'xlsx' spreadsheet, 'pptx' presentation) or opens an " +
        "office file from a URL (docx/xlsx/pptx/odt/pdf/csv/txt…, the URL must allow cross-origin download). Waits until " +
        "the document is loaded; then the document tools (office_get_document_info, office_read_document, " +
        "office_insert_content, …) are available. Refuses to replace a document with unsaved changes unless " +
        "discardChanges is true.",
      inputSchema: {
        type: "object",
        properties: {
          create: { type: "string", enum: [...NEW_TYPES], description: "Type of new blank document." },
          url: { type: "string", description: "URL of a file to open (instead of `create`)." },
          fileName: { type: "string", description: "File name incl. extension, if the URL doesn't show it." },
          discardChanges: { type: "boolean", default: false, description: "Replace the open document even if it has unsaved changes." },
        },
      },
      annotations: { consequentialHint: true },
      execute: async (input: ToolInput) => {
        try {
          const create = typeof input.create === "string" ? input.create : undefined;
          const url = typeof input.url === "string" && input.url ? input.url : undefined;
          if (!create === !url) throw new Error("Pass exactly one of `create` or `url`");
          if (create && !(NEW_TYPES as readonly string[]).includes(create)) {
            throw new Error(`\`create\` must be one of ${NEW_TYPES.join(", ")}`);
          }
          if (url && !/^https?:\/\//i.test(url)) throw new Error("`url` must be an http(s) URL");
          if (current && hasUnsavedChanges() && input.discardChanges !== true) {
            throw new Error(
              `"${current.title}" has unsaved changes. Ask the user to download/save it first, or pass discardChanges: true.`,
            );
          }

          // The editor page reads its parameters on mount: leave it first so
          // a new one mounts even when the editor is already open.
          if (location.pathname === "/editor") await navigate({ to: "/", replace: true });
          notifyDocumentClosed();
          const ready = waitForDocument(OPEN_TIMEOUT);
          let via = "new";

          if (create) {
            await navigate({ to: "/editor", search: { new: create } });
          } else {
            const fileName = (typeof input.fileName === "string" && input.fileName) || fileNameFromUrl(url!) || "document";
            let file: File | null = null;
            try {
              const res = await fetch(url!, { credentials: "omit" });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              file = new File([await res.blob()], fileName);
            } catch {
              file = null; // not downloadable from the page (CORS); let the editor try via the extension
            }
            if (file) {
              const { getEditorServer } = await import("./editor/session");
              await getEditorServer().open(file);
              await navigate({ to: "/editor" });
              via = "download";
            } else {
              await navigate({ to: "/editor", search: { url: url!, fileName } });
              via = "extension";
            }
          }

          let info: OpenDocumentInfo;
          try {
            info = await ready;
          } catch (error) {
            if (via === "extension") {
              throw new Error(
                "The file could not be downloaded by the page (no cross-origin access) and the browser extension did not " +
                  "load it. Ask the user to install the ZIZIYI Office extension or to open the file manually.",
              );
            }
            throw error;
          }
          return toolText({
            opened: true,
            title: info.title,
            editor: info.documentType,
            next: "Document tools are now available; call office_get_document_info.",
          });
        } catch (error) {
          return toolError(error);
        }
      },
    },
  ];
}

/** Registers the app-wide tools for the page's lifetime (or until `signal` aborts). */
export function registerAppTools(navigate: Navigate, signal: AbortSignal) {
  return registerTools(createAppTools(navigate), signal);
}
