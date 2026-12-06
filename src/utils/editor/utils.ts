import { DocumentType } from "./types";

export function getFileExt(name: string) {
  const type = name.split(".").pop() || "";
  return type.toLowerCase();
}

const FILE_NAME_QUERY_KEYS = new Set(["filename", "file_name", "download", "name"]);

export function normalizeFileType(value?: string | null) {
  const fileType = value?.trim().replace(/^\./, "").toLowerCase() || "";
  return fileType in docTypeMap ? fileType : "";
}

export function getFileNameFromUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    for (const [key, value] of url.searchParams) {
      if (FILE_NAME_QUERY_KEYS.has(key.toLowerCase()) && value) {
        return decodeFileName(value).split(/[\\/]/).pop() || "";
      }
    }
    return decodeFileName(url.pathname.split("/").pop() || "");
  } catch {
    return decodeFileName(rawUrl.split(/[?#]/, 1)[0]?.split("/").pop() || "");
  }
}

function decodeFileName(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export enum AppType {
  word = 1,
  slide = 3,
  cell = 2,
  draw = 4,
  pdf = 5,
}

export const docTypeMap = {
  // Document
  docx: AppType.word,
  doc: AppType.word,
  odt: AppType.word,
  rtf: AppType.word,
  txt: AppType.word,
  html: AppType.word,
  mht: AppType.word,
  epub: AppType.word,
  fb2: AppType.word,
  mobi: AppType.word,
  docm: AppType.word,
  dotx: AppType.word,
  dotm: AppType.word,
  oform: AppType.word,
  docxf: AppType.word,

  // Presentation
  pptx: AppType.slide,
  ppt: AppType.slide,
  odp: AppType.slide,
  ppsx: AppType.slide,
  pptm: AppType.slide,
  ppsm: AppType.slide,
  potx: AppType.slide,
  potm: AppType.slide,
  otp: AppType.slide,
  odg: AppType.slide,

  // Spreadsheet
  xlsx: AppType.cell,
  xls: AppType.cell,
  ods: AppType.cell,
  csv: AppType.cell,
  xlsm: AppType.cell,
  xltx: AppType.cell,
  xltm: AppType.cell,
  xlsb: AppType.cell,
  ots: AppType.cell,

  // Draw
  vsdx: AppType.draw,
  vssx: AppType.draw,
  vstx: AppType.draw,
  vsdm: AppType.draw,
  vssm: AppType.draw,
  vstm: AppType.draw,

  // PDF
  pdf: AppType.pdf,
};

/** Whether `ext` is a format the editors open. */
export function isDocumentExtension(ext: string) {
  return Object.hasOwn(docTypeMap, ext.toLowerCase());
}

export function getDocumentType(ext: string) {
  const code = docTypeMap[ext.toLowerCase() as keyof typeof docTypeMap];
  const type = AppType[code] as DocumentType;
  return type || DocumentType.Word;
}

/** Returns the URL for creating a new document of the given type. */
export function getNewUrl(type: string) {
  return `/editor?new=${type}`;
}

// The folder of the editor's pages depends on the editor version (versions.ts)
export const PRELOAD_HTML = "/web-apps/apps/api/documents/preload.html";
export const API_JS = "/web-apps/apps/api/documents/api.js";
