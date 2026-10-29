import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const temporaryDir = mkdtempSync(path.join(tmpdir(), "office-i18n-"));

try {
  const configPath = path.join(temporaryDir, "lingui.config.cjs");
  writeFileSync(configPath, `
const { formatter } = require(${JSON.stringify(require.resolve("@lingui/format-json"))});
module.exports = {
  sourceLocale: "en",
  locales: ["en"],
  format: formatter({ style: "minimal" }),
  catalogs: [{
    path: ${JSON.stringify(path.join(temporaryDir, "{locale}"))},
    include: [${JSON.stringify(path.join(root, "src"))}],
    exclude: ["**/*.gen.ts"],
  }],
};
`);
  execFileSync(process.execPath, [
    path.join(path.dirname(require.resolve("@lingui/cli")), "lingui.js"),
    "extract", "--config", configPath, "--clean", "--overwrite", "--workers", "1",
  ], { cwd: root, stdio: "pipe" });
  const extracted = JSON.parse(readFileSync(path.join(temporaryDir, "en.json"), "utf8"));
  const committed = JSON.parse(readFileSync(path.join(root, "locales/en.json"), "utf8"));
  if (!isDeepStrictEqual(extracted, committed)) {
    throw new Error("Translation catalog is out of date. Run pnpm i18n:extract --clean --overwrite and commit the updated locales.");
  }
  console.log("Translation source catalog is up to date.");
} finally {
  rmSync(temporaryDir, { recursive: true, force: true });
}
