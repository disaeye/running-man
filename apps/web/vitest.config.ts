import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const sharedAlias = {
  "@": resolve(__dirname, "."),
  "@shared": resolve(__dirname, "shared"),
  "@features": resolve(__dirname, "features"),
};

const DOM_TS_TESTS = [
  "features/data/lib/data-completion.test.ts",
  "features/strength/components/StrengthWorkoutEditorParts.test.ts",
];

// Files that declare conflicting module-level vi.mock() factories for the same
// module (`useAgentConsole`) must stay isolated from each other.
const ISOLATED_DOM_TESTS = ["features/agent-console/**/*.test.tsx"];

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias: sharedAlias },
        test: {
          name: "node",
          environment: "node",
          pool: "threads",
          isolate: false,
          include: ["**/*.{test,spec}.ts"],
          exclude: ["e2e/**/*.spec.ts", "node_modules/**", ...DOM_TS_TESTS],
        },
      },
      {
        resolve: { alias: sharedAlias },
        test: {
          name: "dom",
          environment: "jsdom",
          pool: "threads",
          isolate: false,
          setupFiles: ["./vitest.setup.ts"],
          include: ["**/*.{test,spec}.tsx", ...DOM_TS_TESTS],
          exclude: ["e2e/**/*.spec.ts", "node_modules/**", ...ISOLATED_DOM_TESTS],
        },
      },
      {
        resolve: { alias: sharedAlias },
        test: {
          name: "dom-isolated",
          environment: "jsdom",
          pool: "threads",
          isolate: true,
          setupFiles: ["./vitest.setup.ts"],
          include: ISOLATED_DOM_TESTS,
          exclude: ["e2e/**/*.spec.ts", "node_modules/**"],
        },
      },
    ],
  },
});
