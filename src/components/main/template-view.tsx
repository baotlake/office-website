import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Search,
  Files,
  FileText,
  Table,
  Presentation,
  Loader2,
  X,
} from "lucide-react";
import { m } from "@/paraglide/messages.js";
import { useLocale } from "@/i18n";
import { cn } from "@/lib/utils";
import { settingsFocusRing } from "@/components/main/settings-section";
import type { Template } from "@/utils/templates";
import { usePageTitle } from "@/hooks/use-page-title";

export function TemplateView({
  initialTemplates,
}: {
  initialTemplates: Template[];
}) {
  useLocale();
  usePageTitle(m.template_page_title());
  const [searchQuery, setSearchQuery] = useState("");
  const [activeType, setActiveType] = useState("All");
  const [activeCategory, setActiveCategory] = useState("All");
  const [loadingTemplate, setLoadingTemplate] = useState<string | null>(null);

  const templates = initialTemplates;
  const navigate = useNavigate();

  const handleTemplateClick = async (tpl: Template) => {
    if (loadingTemplate) return;
    setLoadingTemplate(tpl.name);
    try {
      const url = `/files/${encodeURIComponent(tpl.filename)}`;
      // The editor opens it from the address, so a reload before any edit
      // (when there is no draft yet) reopens the template.
      await navigate({
        to: "/editor",
        search: { url, fileType: tpl.type, fileName: tpl.filename },
      });
    } catch (err) {
      console.error("Failed to open template:", err);
    } finally {
      setLoadingTemplate(null);
    }
  };

  const types = [
    { name: m.all(), icon: Files, key: "All" },
    { name: m.word(), icon: FileText, key: "Word" },
    { name: m.excel(), icon: Table, key: "Excel" },
    { name: m.powerpoint(), icon: Presentation, key: "PowerPoint" },
  ];

  const categories = [
    "All",
    ...Array.from(new Set(templates.map((t) => t.category))),
  ];

  const getTypeColor = (type: string) => {
    switch (type) {
      case "pptx":
        return "text-orange-600 bg-orange-50/90 border-orange-200/80 dark:bg-orange-950/60 dark:border-orange-800/60 dark:text-orange-300";
      case "docx":
        return "text-blue-600 bg-blue-50/90 border-blue-200/80 dark:bg-blue-950/60 dark:border-blue-800/60 dark:text-blue-300";
      case "xlsx":
        return "text-green-600 bg-green-50/90 border-green-200/80 dark:bg-green-950/60 dark:border-green-800/60 dark:text-green-300";
      default:
        return "text-gray-600 bg-gray-50/90 border-gray-200/80 dark:bg-gray-800/80 dark:border-gray-700 dark:text-gray-300";
    }
  };

  const filteredTemplates = templates.filter((tpl) => {
    const matchesSearch = tpl.name
      .toLowerCase()
      .includes(searchQuery.toLowerCase());
    const matchesType =
      activeType === "All" ||
      (activeType === "Word" && tpl.type === "docx") ||
      (activeType === "Excel" && tpl.type === "xlsx") ||
      (activeType === "PowerPoint" && tpl.type === "pptx");
    const matchesCategory =
      activeCategory === "All" || tpl.category === activeCategory;
    return matchesSearch && matchesType && matchesCategory;
  });

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <header className="space-y-2 px-1">
        <h1 className="text-3xl font-bold tracking-tight">
          {m.template_library()}
        </h1>
        <p className="text-text-secondary">{m.templates_description()}</p>
      </header>

      {/* Filter Bar */}
      <section className="space-y-4 rounded-2xl border border-border/80 bg-muted/40 p-4 sm:p-5 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 lg:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
            <input
              type="text"
              placeholder={m.search_templates()}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={m.search_templates()}
              className={cn(
                "h-10 w-full rounded-xl border border-border/80 bg-white pl-10 pr-9 text-sm shadow-xs transition-colors placeholder:text-muted-foreground hover:border-border dark:bg-input/30",
                settingsFocusRing,
              )}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={m.clear_all_filters()}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-text-secondary transition-colors hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Segmented File Types */}
          <div
            role="tablist"
            aria-label={m.template_library()}
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-white/70 p-1 dark:bg-white/[0.04]"
          >
            {types.map((type) => {
              const selected = activeType === type.key;
              return (
                <button
                  key={type.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveType(type.key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all",
                    settingsFocusRing,
                    selected
                      ? "bg-white text-foreground shadow-xs ring-1 ring-border/70 dark:bg-white/10 dark:ring-white/10"
                      : "text-text-secondary hover:text-foreground",
                  )}
                >
                  <type.icon
                    className={cn(
                      "h-3.5 w-3.5",
                      selected ? "text-primary" : "text-text-secondary",
                    )}
                  />
                  {type.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Category Pills */}
        {categories.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {categories.map((cat) => {
              const selected = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    settingsFocusRing,
                    selected
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-transparent bg-white/70 text-text-secondary hover:border-border/80 hover:text-foreground dark:bg-white/[0.04]",
                  )}
                >
                  {cat === "All" ? m.all() : cat}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Template Grid */}
      <section className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filteredTemplates.length > 0 ? (
          filteredTemplates.map((tpl) => (
            <button
              key={tpl.filename}
              type="button"
              onClick={() => handleTemplateClick(tpl)}
              disabled={!!loadingTemplate}
              className={cn(
                "group flex flex-col gap-2.5 rounded-xl text-left",
                settingsFocusRing,
              )}
            >
              <div className="relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-white shadow-xs transition-all group-hover:border-primary/40 group-hover:shadow-sm dark:bg-white/[0.03]">
                <img
                  src={`/files/${encodeURIComponent(tpl.preview)}`}
                  alt={tpl.name}
                  className="h-auto min-h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-105"
                />

                {loadingTemplate === tpl.name && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/35 backdrop-blur-[1px]">
                    <Loader2 className="h-7 w-7 animate-spin text-white" />
                  </div>
                )}

                <span
                  className={cn(
                    "absolute top-2.5 right-2.5 z-10 rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase backdrop-blur-xs",
                    getTypeColor(tpl.type),
                  )}
                >
                  {tpl.type}
                </span>
              </div>

              <div className="space-y-0.5 px-0.5">
                <p className="line-clamp-1 text-sm font-medium transition-colors group-hover:text-primary">
                  {tpl.name}
                </p>
                <p className="text-xs text-text-secondary">{tpl.category}</p>
              </div>
            </button>
          ))
        ) : (
          <div className="col-span-full rounded-2xl border border-border/80 bg-muted/40 py-16 text-center space-y-3 dark:bg-white/[0.03]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-border/80 bg-white text-text-secondary shadow-xs dark:bg-white/[0.05]">
              <Search className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium text-text-secondary">
              {m.no_templates_found()}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setActiveType("All");
                setActiveCategory("All");
              }}
              className="text-xs font-medium text-primary hover:underline"
            >
              {m.clear_all_filters()}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
