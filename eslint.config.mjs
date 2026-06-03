import { defineConfig, globalIgnores } from "eslint/config";

const eslintConfig = defineConfig([
  globalIgnores([
    ".next/**",
    "dist/**",
    "out/**",
    "build/**",
    ".output/**",
    ".vinxi/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
