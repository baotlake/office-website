import { createFileRoute } from "@tanstack/react-router";
import { createOgImageResponse } from "@/utils/og-image-response";

export const Route = createFileRoute("/opengraph-image.png")({
  server: {
    handlers: {
      GET: async () => createOgImageResponse(),
    },
  },
});
