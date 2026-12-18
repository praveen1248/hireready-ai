import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The admin client bypasses Row Level Security, so only one file may use it.
    ignores: ["lib/resumes/privileged.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["**/supabase/admin"], message: "Add a narrow function to lib/resumes/privileged.ts instead." }],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
