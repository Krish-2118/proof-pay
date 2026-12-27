import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Plain CommonJS: it runs next to submitted code, outside the app.
  { files: ["checks/**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Example code for the Semgrep rules, bad on purpose.
    "test/fixtures/**",
    // Example submissions for the accuracy test.
    "accuracy/samples/**",
  ]),
]);

export default eslintConfig;
