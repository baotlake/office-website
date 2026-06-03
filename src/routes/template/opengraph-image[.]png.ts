import { createFileRoute } from "@tanstack/react-router";
import { createOgImageResponse } from "@/utils/og-image-response";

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
