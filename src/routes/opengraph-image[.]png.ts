import { createFileRoute } from "@tanstack/react-router";
import { createOgImageResponse } from "@/utils/og-image-response";

// Kept for future dynamic OG generation. Page metadata currently uses
// /og.png because TanStack Start prerender writes binary responses as text,
// which corrupts PNG output.
export const Route = createFileRoute("/opengraph-image.png")({
  server: {
    handlers: {
      GET: async () => createOgImageResponse(),
    },
  },
});
