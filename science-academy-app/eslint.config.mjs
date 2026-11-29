import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local Claude Code worktrees (separate checkouts with their own builds).
    ".claude/**",
    // Third-party files served as they are (the map's worker).
    "public/vendor/**",
    // The WhatsApp gateway: a separate small program run on the academy's computer.
    "whatsapp-gateway/**",
  ]),
]);

export default eslintConfig;
