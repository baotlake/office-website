import { createFileRoute } from "@tanstack/react-router";
import { OpenView } from "@/components/main/open-view";
import { MainLayout } from "@/components/main/main-layout";
import { getRecommendedTemplates } from "@/utils/templates";
import { t } from "@lingui/core/macro";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        title: t`Free Online Office Editor — Open & Edit Word, Excel, PowerPoint | ZIZIYI`,
      },
      {
        name: "description",
        content:
          "Open, view, and edit DOCX, XLSX, PPTX files directly in your browser for free. No upload, no login — your documents stay private. Drag & drop with the browser extension.",
      },
      {
        name: "keywords",
        content:
          "online office editor, free Word editor online, free Excel editor online, free PowerPoint editor online, open docx online, edit xlsx in browser, edit pptx in browser, no upload document editor, privacy first office, ZIZIYI Office",
      },
      {
        property: "og:title",
        content: "Free Online Office Editor — Word, Excel, PowerPoint | ZIZIYI",
      },
      {
        property: "og:description",
        content:
          "Edit Office documents in your browser for free. No upload, no login — fully private.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://office.ziziyi.com" },
      { property: "og:site_name", content: "ZIZIYI Office" },
      { property: "og:locale", content: "en_US" },
      {
        property: "og:image",
        content: "https://office.ziziyi.com/opengraph-image.png",
      },
      { name: "twitter:card", content: "summary_large_image" },
      {
        name: "twitter:title",
        content: "Free Online Office Editor — Word, Excel, PowerPoint | ZIZIYI",
      },
      {
        name: "twitter:description",
        content:
          "Edit Office documents in your browser for free. No upload, no login — fully private.",
      },
      {
        name: "twitter:image",
        content: "https://office.ziziyi.com/opengraph-image.png",
      },
      { name: "robots", content: "index, follow" },
    ],
    links: [{ rel: "canonical", href: "https://office.ziziyi.com" }],
  }),
  component: HomePage,
});

function HomePage() {
  return (
    <MainLayout>
      <OpenView recommendedTemplates={getRecommendedTemplates()} />
    </MainLayout>
  );
}
