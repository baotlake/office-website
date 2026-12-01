import js from "@eslint/js";
import paraglide from "@inlang/paraglide-js/eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  globalIgnores([
    "dist/**",
    "out/**",
    "build/**",
    ".output/**",
    ".vinxi/**",
    "src/routeTree.gen.ts",
    "src/paraglide/**",
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { paraglide },
    rules: {
      "paraglide/no-dynamic-message-access": [
        "error",
        { messageModuleDirectories: ["paraglide"] },
      ],
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
]);

export default eslintConfig;
