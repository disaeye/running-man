import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Tests run in `node` by default; a test that needs the DOM opts in with a
// `// @vitest-environment jsdom` control comment on its first line. This is
// per-file by actual dependency rather than by extension, because two `.ts`
// tests render components. jsdom initialisation was ~87% of the suite's wall
// time when it was applied to all 59 files; only 11 need it.
//
// The setup file is guarded with `typeof window !== "undefined"` so it is a
// no-op under node.
export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["**/*.{test,spec}.{ts,tsx}"],
    exclude: ["e2e/**/*.spec.ts", "node_modules/**"],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "."),
      "@shared": resolve(__dirname, "shared"),
      "@features": resolve(__dirname, "features"),
    },
  },
});
