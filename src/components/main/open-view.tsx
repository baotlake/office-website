import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  FolderOpen,
  Clock,
  X,
  Loader2,
  Plus,
  Sparkles,
  ArrowRight,
  FilePen,
} from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { FilePickerCard } from "@/components/file-picker-card";
import { LocalFontsCard } from "@/components/local-fonts-card";
import { DraftsList } from "@/components/drafts-list";
import { DraftsDialog } from "@/components/drafts-dialog";
import { useStorageUsage } from "@/hooks/use-storage-usage";
import { DocumentIcon } from "@/components/document-icon";
import { settingsFocusRing } from "@/components/main/settings-section";
import { getDocConfig } from "@/lib/document-types";
import type { Template } from "@/utils/templates";
import { usePageTitle } from "@/hooks/use-page-title";
import {
  getRecentFiles,
  openRecentFile,
  removeRecentFile,
  addRecentFile,
  formatFileSize,
  formatRelativeTime,
  type RecentFileRecord,
} from "@/utils/recent-files";

/** Drafts listed on the home page; the rest are in the dialog */
const HOME_DRAFTS = 6;

export function OpenView({
  recommendedTemplates,
}: {
  recommendedTemplates: Template[];
}) {
  useLocale();
  usePageTitle(
    m.home_page_title(),
  );
  const [recentFiles, setRecentFiles] = useState<RecentFileRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingTemplate, setLoadingTemplate] = useState<string | null>(null);
  const [draftsDialogOpen, setDraftsDialogOpen] = useState(false);
  const { usage } = useStorageUsage();
  const drafts = usage?.drafts ?? [];

  const navigate = useNavigate();
  // Load recent files on mount
  useEffect(() => {
    loadRecentFiles();
  }, []);

  const loadRecentFiles = async () => {
    try {
      setIsLoading(true);
      const files = await getRecentFiles();
      setRecentFiles(files);
    } catch (error) {
      console.error("Failed to load recent files:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecentFileClick = async (record: RecentFileRecord) => {
    try {
      const file = await openRecentFile(record);
      if (file) {
        await handleFileSelectWithHandle(file, record.handle);
      } else {
        // File couldn't be opened, refresh the list
        await loadRecentFiles();
      }
    } catch (error) {
      console.error("Failed to open recent file:", error);
      await loadRecentFiles();
    }
  };

  const handleTemplateClick = async (tpl: Template) => {
    if (loadingTemplate) return;
    setLoadingTemplate(tpl.name);
    try {
      const url = `/files/${encodeURIComponent(tpl.filename)}`;
      // The editor opens it from the address, so a reload before any edit
      // (when there is no draft yet) reopens the template.
      await navigate({ to: "/editor", search: { url, fileType: tpl.type, fileName: tpl.filename } });
    } catch (err) {
      console.error("Failed to open template:", err);
    } finally {
      setLoadingTemplate(null);
    }
  };

  const handleRemoveRecentFile = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await removeRecentFile(id);
      await loadRecentFiles();
    } catch (error) {
      console.error("Failed to remove recent file:", error);
    }
  };

  const handleFileSelectWithHandle = async (
    file: File,
    handle?: FileSystemFileHandle,
  ) => {
    // Only save files with FileHandle (can be reopened)
    if (handle) {
      try {
        await addRecentFile(handle);
        await loadRecentFiles();
      } catch (error) {
        console.error("Failed to add to recent files:", error);
      }
    }

    // Open the file and navigate to editor
    const [{ getEditorServer }, { openLocalFile }] = await Promise.all([
      import("@/utils/editor/session"),
      import("@/utils/editor/open-file"),
    ]);
    // Continues the file's draft if it has one; with a handle, saving
    // writes back to the file
    const draft = await openLocalFile(getEditorServer(), file, { handle });
    await navigate(draft ? { to: "/editor", search: { draft } } : { to: "/editor" });
  };

  const newDocTypes = [
    {
      type: "docx",
      label: m.document(),
    },
    {
      type: "xlsx",
      label: m.spreadsheet(),
    },
    {
      type: "pptx",
      label: m.presentation(),
    },
    { type: "pdf", label: m.pdf() },
  ];

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <section>
        {/* File Picker Card for uploading files */}
        <FilePickerCard onFileSelectWithHandle={handleFileSelectWithHandle} />
      </section>

      {/* Explains device fonts before the browser asks for them */}
      <LocalFontsCard />

      {/* Quick Start Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <Plus className="h-4 w-4 shrink-0 text-primary/80" />
          <h2 className="text-[13px] font-semibold tracking-wide text-text-secondary">
            {m.new()}
          </h2>
        </div>
        <div className="grid grid-cols-2 gap-3 md:flex md:flex-nowrap md:items-stretch">
          {newDocTypes.map(({ type, label }) => {
            const doc = getDocConfig(type);
            return (
              <Link
                key={type}
                to="/editor"
                search={{ new: type }}
                className={cn(
                  "group flex flex-col items-center justify-center gap-2.5 overflow-hidden rounded-2xl border border-border/80 bg-muted/40 p-4 transition-all hover:bg-white hover:shadow-xs md:min-w-0 md:flex-1 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]",
                  settingsFocusRing,
                  doc.hoverBorderColor,
                )}
              >
                <DocumentIcon
                  type={type}
                  className={cn(
                    "transition-all duration-300",
                    doc.hoverBgColor,
                  )}
                  iconClassName="group-hover:text-white"
                />
                <span className="text-xs font-medium text-text-secondary transition-colors group-hover:text-foreground">
                  {label}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Common Templates */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-primary/80" />
            <h2 className="text-[13px] font-semibold tracking-wide text-text-secondary">
              {m.recommended()}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigate({ to: "/template" })}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {m.more_templates()}
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          {recommendedTemplates.map((tpl) => (
            <button
              key={tpl.filename}
              type="button"
              className={cn(
                "group flex flex-col gap-2 rounded-xl text-left",
                settingsFocusRing,
              )}
              onClick={() => handleTemplateClick(tpl)}
              disabled={!!loadingTemplate}
            >
              <div className="relative aspect-16/10 w-full overflow-hidden rounded-xl border border-border/80 bg-white shadow-xs transition-all group-hover:border-primary/40 group-hover:shadow-sm dark:bg-white/[0.03]">
                <img
                  src={`/files/${encodeURIComponent(tpl.preview)}`}
                  alt={tpl.name}
                  className="h-auto min-h-full w-full object-cover object-top opacity-95 transition-transform duration-500 group-hover:scale-105 group-hover:opacity-100"
                />

                {loadingTemplate === tpl.name && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                  </div>
                )}

                <span
                  className={cn(
                    "absolute top-2 right-2 z-10 rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                    getDocConfig(tpl.type).color,
                    "dark:bg-zinc-900/80 dark:text-white",
                    getDocConfig(tpl.type).lightBgColor,
                  )}
                >
                  {tpl.type}
                </span>
              </div>
              <span className="truncate px-0.5 text-xs font-medium transition-colors group-hover:text-primary">
                {tpl.name}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Drafts: documents with edits kept in this browser */}
      {drafts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-2">
              <FilePen className="h-4 w-4 shrink-0 text-primary/80" />
              <h2 className="text-[13px] font-semibold tracking-wide text-text-secondary">
                {m.drafts()}
              </h2>
              <span className="text-xs tabular-nums text-text-secondary/75">
                ·{" "}
                {m.drafts_usage({
                  count: drafts.length,
                  size: formatFileSize(usage!.draftsSize),
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDraftsDialogOpen(true)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary hover:underline",
                settingsFocusRing,
              )}
            >
              {m.manage()}
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <DraftsList drafts={drafts.slice(0, HOME_DRAFTS)} layout="grid" />
        </section>
      )}

      <DraftsDialog
        open={draftsDialogOpen}
        onClose={() => setDraftsDialogOpen(false)}
      />

      {/* Recent Files */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <Clock className="h-4 w-4 shrink-0 text-primary/80" />
          <h2 className="text-[13px] font-semibold tracking-wide text-text-secondary">
            {m.recent()}
          </h2>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center rounded-2xl border border-border/80 bg-muted/40 p-10 dark:bg-white/[0.03]">
            <div className="text-center text-text-secondary">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
              <p className="text-sm">{m.loading_recent_files()}</p>
            </div>
          </div>
        ) : recentFiles.length === 0 ? (
          <div className="flex items-center justify-center rounded-2xl border border-border/80 bg-muted/40 p-10 dark:bg-white/[0.03]">
            <div className="space-y-1.5 text-center text-text-secondary">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-border/80 bg-white shadow-xs dark:bg-white/[0.05]">
                <FolderOpen className="h-5 w-5 text-text-secondary/80" />
              </div>
              <p className="text-sm font-medium text-foreground">
                {m.no_recent_files()}
              </p>
              <p className="text-xs">{m.recent_files_description()}</p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-muted/40 dark:bg-white/[0.03]">
            {recentFiles.map((file) => (
              <div
                key={file.path}
                onClick={() => handleRecentFileClick(file)}
                className="group flex w-full cursor-pointer items-center justify-between px-4 py-3 transition-colors hover:bg-white/80 dark:hover:bg-white/[0.04]"
                title={m.reopen_file()}
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <DocumentIcon type={file.type} size="sm" />
                  <div className="min-w-0 text-left">
                    <p className="truncate text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-text-secondary">
                      {formatRelativeTime(file.updatedAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleRemoveRecentFile(e, file.path)}
                  className={cn(
                    "rounded-lg p-1.5 text-text-secondary opacity-0 transition-all hover:bg-border/50 hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100",
                    settingsFocusRing,
                  )}
                  title={m.remove_from_recent()}
                  aria-label={m.remove_from_recent()}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
