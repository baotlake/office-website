/**
 * "Download as JPG/PNG/…" support.
 *
 * For image formats the editor posts Editor.bin and DocumentServer renders the
 * pages with its doctrenderer — which the in-browser x2t does not have. The
 * PDF export, however, works (the editor posts its own renderer stream), and
 * x2t can rasterize PDFs. So image downloads are turned into PDF downloads in
 * the editor, and the mock server converts the PDF to images.
 *
 * Only names sdkjs exports are touched: Asc.asc_CDownloadOptions,
 * its asc_setFileType, and the editor API's asc_DownloadAs.
 */

type FileTypes = Record<string, number>;

type EditorWindow = Window & {
  Asc?: {
    editor?: { asc_DownloadAs?: (...args: unknown[]) => unknown };
    asc_CDownloadOptions?: DownloadOptionsCtor;
    c_oAscFileType?: FileTypes;
  };
};

type DownloadOptions = { asc_setFileType(type: number): void; __fileType?: number };
type DownloadOptionsCtor = (new (fileType: number, isDownloadEvent?: boolean) => DownloadOptions) & {
  prototype: DownloadOptions;
};

export type ImageExportFormat = {
  /** x2t thumbnail format: 1 bmp, 2 gif, 3 jpg, 4 png */
  format: number;
  ext: "bmp" | "gif" | "jpg" | "png";
};

const PATCHED = Symbol.for("office.imageExportPatched");

/**
 * Patches the editor so image downloads go through PDF. `onImageExport` is
 * told which image format the user asked for right before the PDF request.
 */
export function patchImageExport(win: Window, onImageExport: (format: ImageExportFormat) => void): boolean {
  const w = win as EditorWindow & { [PATCHED]?: boolean };
  const Asc = w.Asc;
  const api = Asc?.editor;
  const Original = Asc?.asc_CDownloadOptions;
  const types = Asc?.c_oAscFileType;
  if (!Asc || !api?.asc_DownloadAs || !Original || !types?.PDF) return false;
  if (w[PATCHED]) return true;

  const imageFormats = new Map<number, ImageExportFormat>(
    [
      [types.PNG, { format: 4, ext: "png" }],
      [types.JPG, { format: 3, ext: "jpg" }],
      [types.BMP, { format: 1, ext: "bmp" }],
      [types.GIF, { format: 2, ext: "gif" }],
    ].filter(([type]) => typeof type === "number") as [number, ImageExportFormat][],
  );

  // Remember the requested type on the options object; sdkjs keeps it in a
  // minified property we can't read.
  function DownloadOptions(this: unknown, fileType: number, isDownloadEvent?: boolean) {
    const options = new Original!(fileType, isDownloadEvent);
    options.__fileType = fileType;
    return options;
  }
  DownloadOptions.prototype = Original.prototype;
  const setFileType = Original.prototype.asc_setFileType;
  Original.prototype.asc_setFileType = function (this: DownloadOptions, type: number) {
    this.__fileType = type;
    return setFileType.call(this, type);
  };
  Asc.asc_CDownloadOptions = DownloadOptions as unknown as DownloadOptionsCtor;

  const downloadAs = api.asc_DownloadAs;
  api.asc_DownloadAs = function (this: unknown, ...args: unknown[]) {
    const options = args[0] as DownloadOptions | undefined;
    const image = options?.__fileType !== undefined ? imageFormats.get(options.__fileType) : undefined;
    if (image) {
      onImageExport(image);
      setFileType.call(options!, types.PDF!);
    }
    return downloadAs.apply(this, args);
  };

  w[PATCHED] = true;
  return true;
}

/** Number of entries in a zip file (central directory), or 0 if not a zip. */
export function countZipEntries(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let end = data.length - 22; end >= Math.max(0, data.length - 65557); end--) {
    if (view.getUint32(end, true) === 0x06054b50) return view.getUint16(end + 10, true);
  }
  return 0;
}
