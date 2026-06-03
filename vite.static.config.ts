import { defineConfig } from "vite";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(rootDir, "dist/client");

export default defineConfig({
  plugins: [
    {
      name: "static-clean-url-preview",
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url) {
            next();
            return;
          }

          const url = new URL(req.url, "http://localhost");
          const cleanPath = decodeURIComponent(url.pathname);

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
