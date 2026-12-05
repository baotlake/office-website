import { createFileRoute } from "@tanstack/react-router";
import { EditorPage } from "@/components/editor/page";
import { useSyncLanguagePreference } from "@/i18n";

interface EditorSearch {
  draft?: string;
  editing?: string;
  fileId?: string;
  fileName?: string;
  fileType?: string;
  lang?: string;
  new?: string;
  theme?: string;
  url?: string;
}

export const Route = createFileRoute("/editor")({
  validateSearch: (search): EditorSearch => ({
    draft: typeof search.draft === "string" ? search.draft : undefined,
    editing: typeof search.editing === "string" ? search.editing : undefined,
    fileId: typeof search.fileId === "string" ? search.fileId : undefined,
    fileName: typeof search.fileName === "string" ? search.fileName : undefined,
    fileType: typeof search.fileType === "string" ? search.fileType : undefined,
    lang: typeof search.lang === "string" ? search.lang : undefined,
    new: typeof search.new === "string" ? search.new : undefined,
    theme: typeof search.theme === "string" ? search.theme : undefined,
    url: typeof search.url === "string" ? search.url : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Document Editor — ZIZIYI Office" },
      {
        name: "description",
        content:
          "Edit Word, Excel, and PowerPoint files directly in your browser. No upload, no server — fully private.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [{ rel: "canonical", href: "https://office.ziziyi.com/editor" }],
  }),
  component: EditorRoute,
});

function EditorRoute() {
  useSyncLanguagePreference();
  return <EditorPage />;
}
