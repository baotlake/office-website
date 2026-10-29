import { createFileRoute } from "@tanstack/react-router";
import { useLingui } from "@lingui/react/macro";
import { Loader2 } from "lucide-react";
import { MainLayout } from "@/components/main/main-layout";
import { FilePickerCard } from "@/components/file-picker-card";
import { usePwa } from "@/components/pwa-provider";
import { usePageTitle } from "@/hooks/use-page-title";

export const Route = createFileRoute("/open")({
  head: () => ({
    meta: [
      { title: "Open file — ZIZIYI Office" },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: OpenFilePage,
});

function OpenFilePage() {
  const { t } = useLingui();
  const { openingFile, fileError, openSelectedFile } = usePwa();
  usePageTitle(t`Open file — ZIZIYI Office`);

  return (
    <MainLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">{t`Open file`}</h1>
        {fileError && (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
            {fileError === "multiple-files"
              ? t`Open one file at a time.`
              : t`Could not open this file. Choose a file to try again.`}
          </p>
        )}
        {openingFile ? (
          <div role="status" className="flex items-center justify-center gap-3 py-20 text-muted-foreground">
            <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
            {t`Opening file...`}
          </div>
        ) : (
          <FilePickerCard onFileSelectWithHandle={openSelectedFile} />
        )}
      </div>
    </MainLayout>
  );
}
