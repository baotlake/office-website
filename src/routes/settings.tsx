import { createFileRoute } from "@tanstack/react-router";
import { MainLayout } from "@/components/main/main-layout";
import { SettingsView } from "@/components/main/settings-view";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — ZIZIYI Office" },
      {
        name: "description",
        content:
          "Customize your ZIZIYI Office experience: change editor theme, language, and plugin preferences.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <MainLayout>
      <SettingsView />
    </MainLayout>
  );
}
