import { defineConfig } from "vitest/config";
import { solidNative } from "@vipierozan99/solid-native-testing/vitest";

// The repo's unit tests (docs/testing.md, L1) run with the same Vitest plugin apps use: JSX
// compiled as Metro does, React Native's modules stubbed, a fake gesture module.
export default defineConfig({
  plugins: [solidNative({ diagnostics: "fail" })],
  test: {
    include: ["{packages,apps,templates}/*/test/**/*.test.{ts,tsx}"],
  },
});
