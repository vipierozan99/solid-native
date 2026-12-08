import { defineConfig } from "vitest/config";
import { solidNative } from "@vipierozan99/solid-native-testing/vitest";

// Unit tests: `pnpm test`. The plugin compiles JSX as Metro does and fakes the native side.
// `diagnostics: "fail"`: a test that raises a dev warning fails (`allowDiagnostics` allows one).
export default defineConfig({
  plugins: [solidNative({ diagnostics: "fail" })],
  test: { include: ["test/**/*.test.{ts,tsx}"] },
});
