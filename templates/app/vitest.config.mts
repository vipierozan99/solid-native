import { defineConfig } from "vitest/config";
import { solidNative } from "@solid-native/testing/vitest";

// Unit tests: `pnpm test`. The plugin compiles JSX as Metro does and fakes the native side.
export default defineConfig({
  plugins: [solidNative()],
  test: { include: ["test/**/*.test.{ts,tsx}"] },
});
