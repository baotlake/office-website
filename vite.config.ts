import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    tailwindcss(),
    tanstackStart({
      prerender: {
        enabled: true,
        crawlLinks: false,
        autoStaticPathsDiscovery: false,
      },
      pages: [
        { path: "/" },
        { path: "/about" },
        { path: "/template" },
        {
          path: "/settings",
          sitemap: { exclude: true },
        },
        {
          path: "/editor",
          sitemap: { exclude: true },
        },
      ],
    }),
    viteReact(),
  ],
});
