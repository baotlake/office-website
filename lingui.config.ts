import { defineConfig } from "@lingui/cli";
import { formatter } from "@lingui/format-json";
import { locales } from "@ziziyi/utils";

export default defineConfig({
  sourceLocale: "en",
  locales: locales,
  format: formatter({ style: "minimal" }),
  fallbackLocales: {
    default: "en",
  },
  catalogs: [
    {
      path: "locales/{locale}",
      include: ["components/", "src", "store", "utils"],
      exclude: ["**/*.gen.ts", "dist", "node_modules"],
    },
  ],
  compileNamespace: "ts",
});
