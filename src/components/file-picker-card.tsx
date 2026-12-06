import { Upload, FileText, FolderOpen, Download } from "lucide-react";
import { useRef, useState, useEffect } from "react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";

interface FilePickerCardProps {
  onFileSelect?: (file: File) => void;
  onFileSelectWithHandle?: (file: File, handle?: FileSystemFileHandle) => void;
  accept?: string;
}

export function FilePickerCard({
  onFileSelect,
  onFileSelectWithHandle,
  accept = ".docx,.doc,.xlsx,.xls,.pptx,.ppt,.pdf",
}: FilePickerCardProps) {
  useLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [supportsFileSystemAPI, setSupportsFileSystemAPI] = useState(false);
  const showQuickAccess =
    import.meta.env.VITE_ENABLE_FILE_QUICK_ACCESS === "true";

  // Check if File System Access API is supported
  useEffect(() => {
    if (typeof window !== "undefined" && "showOpenFilePicker" in window) {
      setSupportsFileSystemAPI(true);
    }
  }, []);

  const handleClick = async () => {
    // Prefer File System Access API if available
    if (supportsFileSystemAPI) {
      try {
        // @ts-expect-error File System Access API is not available in all TS DOM libs.
        const [fileHandle] = await window.showOpenFilePicker({
          types: [
            {
              description: "Office Documents",
              accept: {
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
                  [".docx"],
                "application/msword": [".doc"],
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
                  [".xlsx"],
                "application/vnd.ms-excel": [".xls"],
                "application/vnd.openxmlformats-officedocument.presentationml.presentation":
                  [".pptx"],
                "application/vnd.ms-powerpoint": [".ppt"],
                "application/pdf": [".pdf"],
              },
            },
          ],
          multiple: false,
        });

        const file = await fileHandle.getFile();
        if (file) {
          if (onFileSelectWithHandle) {
            onFileSelectWithHandle(file, fileHandle);
          } else if (onFileSelect) {
            onFileSelect(file);
          }
        }
        return;
      } catch (err: any) {
        // If the user cancelled the picker, don't fallback to the regular input
        if (err.name === "AbortError") return;
        console.warn("File System Access API error, falling back:", err);
      }
    }

    // Fallback to regular file input
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Regular file input doesn't provide handle
      if (onFileSelectWithHandle) {
        onFileSelectWithHandle(file, undefined);
      } else if (onFileSelect) {
        onFileSelect(file);
      }
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);

    if (!e.dataTransfer) return;

    // 同步获取文件和项目，防止异步后 DataTransfer 被浏览器清除
    const files = Array.from(e.dataTransfer.files);
    const items = Array.from(e.dataTransfer.items);

    if (items.length > 0 && items[0].kind === "file") {
      const item = items[0];
      try {
        const handle = await (item as any).getAsFileSystemHandle?.();
        if (handle && handle.kind === "file") {
          const file = files[0];
          if (file) {
            if (onFileSelectWithHandle) {
              onFileSelectWithHandle(file, handle);
            } else if (onFileSelect) {
              onFileSelect(file);
            }
            return;
          }
        }
      } catch (err) {
        console.log("Could not get FileSystemHandle from drag:", err);
      }
    }

    // 回退到常规文件对象
    const fallbackFile = files[0];
    if (fallbackFile) {
      if (onFileSelectWithHandle) {
        onFileSelectWithHandle(fallbackFile, undefined);
      } else if (onFileSelect) {
        onFileSelect(fallbackFile);
      }
    }
  };

  // Handle File System Access API folder picker
  const handleFolderPick = async (
    startIn: "documents" | "desktop" | "downloads",
  ) => {
    if (!supportsFileSystemAPI) return;

    try {
      // @ts-expect-error File System Access API is not available in all TS DOM libs.
      const [fileHandle] = await window.showOpenFilePicker({
        startIn,
        types: [
          {
            description: "Office Documents",
            accept: {
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
                [".docx"],
              "application/msword": [".doc"],
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
                [".xlsx"],
              "application/vnd.ms-excel": [".xls"],
              "application/vnd.openxmlformats-officedocument.presentationml.presentation":
                [".pptx"],
              "application/vnd.ms-powerpoint": [".ppt"],
              "application/pdf": [".pdf"],
            },
          },
        ],
        multiple: false,
      });

      const file = await fileHandle.getFile();
      if (file) {
        // Prefer the new callback with handle, fallback to old one
        if (onFileSelectWithHandle) {
          onFileSelectWithHandle(file, fileHandle);
        } else if (onFileSelect) {
          onFileSelect(file);
        }
      }
    } catch (err) {
      // User cancelled or error occurred
      console.log("File picker cancelled or error:", err);
    }
  };

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept={accept}
        onChange={handleFileChange}
      />

      <div
        onClick={handleClick}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        className={`
          w-full flex flex-col items-center justify-center rounded-2xl border border-dashed p-6 sm:p-8
          transition-all duration-200 group cursor-pointer
          ${
            isDragOver
              ? "border-primary bg-primary/[0.06] ring-2 ring-primary/20"
              : "border-border bg-muted/40 hover:border-primary/50 hover:bg-muted/60 dark:bg-white/[0.03] dark:hover:bg-white/[0.05]"
          }
        `}
      >
        <div
          className={`
          mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border shadow-xs
          transition-all duration-200
          ${
            isDragOver
              ? "border-primary bg-primary text-white scale-105"
              : "border-border/80 bg-white text-primary group-hover:border-primary/40 dark:bg-white/[0.06]"
          }
        `}
        >
          <Upload className="h-5 w-5" />
        </div>

        <div className="w-full text-center">
          <h3 className="mb-1 text-base font-semibold text-foreground">
            {isDragOver ? m.drop_file_here() : m.choose_a_file()}
          </h3>
          <p className="mx-auto mb-1 max-w-md text-sm leading-relaxed text-text-secondary">
            {m.file_picker_description()}
          </p>
          <p className="text-xs text-text-secondary/75">
            {m.supported_formats()}
          </p>

          {/* Quick access buttons for File System Access API */}
          {supportsFileSystemAPI && showQuickAccess && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleFolderPick("documents");
                }}
                className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-white px-3.5 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-sidebar-hover dark:bg-white/[0.05]"
              >
                <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>{m.docs()}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleFolderPick("desktop");
                }}
                className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-white px-3.5 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-sidebar-hover dark:bg-white/[0.05]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                <span>{m.desktop()}</span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleFolderPick("downloads");
                }}
                className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-white px-3.5 py-1.5 text-xs font-medium text-foreground shadow-xs transition-colors hover:border-primary/40 hover:bg-sidebar-hover dark:bg-white/[0.05]"
              >
                <Download className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                <span>{m.downloads()}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
