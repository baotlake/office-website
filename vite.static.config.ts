import { defineConfig } from "vite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(rootDir, "dist/client");
const immutableCache = "public, max-age=31556952, immutable";

export default defineConfig({
  plugins: [
    {
      name: "static-clean-url-preview",
      configurePreviewServer(server) {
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

          if (cleanPath !== "/" && !path.extname(cleanPath)) {
            const indexPath = path.join(clientDir, cleanPath, "index.html");

            if (existsSync(indexPath)) {
              req.url = `${cleanPath}/index.html${url.search}`;
            }
          }

          next();
        });
      },
    },
  ],
});
