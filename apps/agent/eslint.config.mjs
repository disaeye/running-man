import js from "@eslint/js";
import tseslint from "typescript-eslint";

function forbidImports(patterns, message) {
  return {
    "no-restricted-imports": [
      "error",
      {
        patterns: [{ group: patterns, message }],
      },
    ],
  };
}

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "coverage/**", "eslint.config.mjs"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true, allowBoolean: true },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      complexity: ["error", { max: 10 }],
      "max-lines-per-function": ["error", { max: 30, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ["src/store/**/*.ts"],
    rules: forbidImports(
      ["**/capabilities/**", "**/runtime/**", "**/gateway/**", "**/entries/**"],
      "store/ must not import higher layers",
    ),
  },
  {
    files: ["src/capabilities/**/*.ts"],
    rules: forbidImports(
      ["**/runtime/**", "**/gateway/**", "**/entries/**"],
      "capabilities/ may only depend on store/",
    ),
  },
  {
    files: ["src/runtime/**/*.ts"],
    rules: forbidImports(
      ["**/gateway/**", "**/entries/**"],
      "runtime/ must not import gateway/ or entries/",
    ),
  },
  {
    files: ["src/gateway/**/*.ts"],
    rules: forbidImports(
      ["**/entries/**"],
      "gateway/ must not import entries/",
    ),
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
);
