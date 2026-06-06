import { createFileRoute } from "@tanstack/react-router";
import { MainLayout } from "@/components/main/main-layout";
import { TemplateView } from "@/components/main/template-view";
import { getTemplates } from "@/utils/templates";

const ogImageUrl = "https://office.ziziyi.com/og.png";

export const Route = createFileRoute("/template")({
  head: () => ({
    meta: [
      {
        title: "Free Office Templates — Word, Excel & PowerPoint | ZIZIYI Office",
      },
      {
        name: "description",
        content:
          "Download free professional templates for Word documents, Excel spreadsheets, and PowerPoint presentations. No login required — open and edit directly in your browser.",
      },
      {
        name: "keywords",
        content:
          "free office templates, free Word template, free Excel template, free PowerPoint template, resume template free, spreadsheet template free, presentation template free, document template online, ZIZIYI Office",
      },
      {
        property: "og:title",
        content: "Free Office Templates — Word, Excel & PowerPoint | ZIZIYI Office",
      },
      {
        property: "og:description",
        content:
          "Free professional templates for Word, Excel, and PowerPoint. Edit directly in your browser — no login needed.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://office.ziziyi.com/template" },
      {
        property: "og:image",
        content: ogImageUrl,
      },
      { name: "twitter:card", content: "summary_large_image" },
      {
        name: "twitter:title",
        content: "Free Office Templates — Word, Excel & PowerPoint | ZIZIYI Office",
      },
      {
        name: "twitter:description",
        content:
          "Free professional templates for Word, Excel, and PowerPoint. Edit directly in your browser.",
      },
      {
        name: "twitter:image",
        content: ogImageUrl,
      },
      { name: "robots", content: "index, follow" },
    ],
    links: [{ rel: "canonical", href: "https://office.ziziyi.com/template" }],
  }),
  component: TemplatePage,
});

function TemplatePage() {
  return (
    <MainLayout>
      <TemplateView initialTemplates={getTemplates()} />
    </MainLayout>
  );
}
