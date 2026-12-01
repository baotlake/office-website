import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { paraglideVitePlugin } from "@inlang/paraglide-js";
import { build as esbuild } from "esbuild";
import type { Plugin } from "vite";

const immutableCache = "public, max-age=31556952, immutable";

function x2tDevHeaders(): Plugin {
  return {
    name: "x2t-dev-headers",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url) {
          next();
          return;
        }

        const url = new URL(req.url, "http://localhost");
        const cleanPath = decodeURIComponent(url.pathname);

        if (cleanPath === "/x2t/x2t.wasm") {
          res.setHeader("Content-Encoding", "br");
        } else if (cleanPath.startsWith("/x2t-")) {
          res.setHeader("Content-Encoding", "br");
          res.setHeader("Cache-Control", immutableCache);
        }

        next();
      });
    },
  };
}

function x2tClassicWorkerDevBundle(): Plugin {
  return {
    name: "x2t-classic-worker-dev-bundle",
    apply: "serve",
    enforce: "post",
    async transform(_code, id) {
      if (
        !id.includes("x2t.worker.ts?") ||
        !id.includes("worker_file") ||
        !id.includes("type=classic")
      ) {
        return null;
      }

      const workerPath = id.slice(0, id.indexOf("?"));
      const result = await esbuild({
        entryPoints: [workerPath],
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2020",
        write: false,
        sourcemap: "inline",
      });
      const [output] = result.outputFiles;

      return output ? { code: output.text, map: null } : null;
    },
  };
}

export default defineConfig({
  plugins: [
    x2tDevHeaders(),
    x2tClassicWorkerDevBundle(),
    paraglideVitePlugin({
      project: "./project.inlang",
      outdir: "./src/paraglide",
      outputStructure: "message-modules",
      strategy: ["baseLocale"],
      emitTsDeclarations: true,
    }),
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
          path: "/open",
          sitemap: { exclude: true },
        },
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
    react(),
    tsconfigPaths(),
    tailwindcss(),
  ],
});
