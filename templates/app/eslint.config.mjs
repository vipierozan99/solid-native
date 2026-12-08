// Lint: `npx eslint .`. eslint-plugin-solid's Solid 2 rules catch the mistakes that fail
// silently in Solid, such as destructured props, early returns in components and signals read
// once (they stop updating, without an error).
import solid from "eslint-plugin-solid/configs/v2";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["android/", "ios/", "node_modules/", "vendor/", "*.config.js", "index.js"] },
  {
    files: ["**/*.{ts,tsx}"],
    ...solid,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { project: "tsconfig.json", tsconfigRootDir: import.meta.dirname },
    },
    settings: {
      solid: {
        ...solid.settings?.solid,
        // Solid's control flow (`For`, `Show`, `Errored`) is also re-exported from here.
        moduleSources: ["@vipierozan99/solid-native-renderer"],
      },
    },
    rules: {
      ...solid.rules,
      // Web-only: CSS names and units, and HTML nesting. React Native styles are camelCase numbers.
      "solid/style-prop": "off",
      "solid/validate-jsx-nesting": "off",
      // `toUI(() => ...)` tracks the signals its function reads, like createMemo.
      "solid/reactivity": ["warn", { customReactiveFunctions: ["toUI"] }],
    },
  },
];
