import { createFileRoute } from "@tanstack/react-router";
import { createOgImageResponse } from "@/utils/og-image-response";

// Kept for future template-specific dynamic OG generation. Page metadata
// currently uses /og.png because prerendered binary PNG responses are
// corrupted by the current TanStack Start text write path.
export const Route = createFileRoute("/template/opengraph-image.png")({
  server: {
    handlers: {
      GET: async () =>
        createOgImageResponse({
          title: "Free Office Templates",
          subtitle: "Word | Excel | PowerPoint - Ready to use",
        }),
    },
  },
});
