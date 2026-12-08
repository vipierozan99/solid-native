import type { Plugin } from "vite";

/**
 * The Vitest plugin for testing Solid Native components: JSX compiled as Metro does, React
 * Native's modules stubbed, a fake gesture module and cleanup after each test (docs/testing.md,
 * "Testing an app").
 */
export function solidNative(options?: {
  /** `false` leaves out the setup file (the fake gesture module and cleanup after each test). */
  setup?: boolean;
  /**
   * `"fail"`: a test that raised a dev warning (Solid's or Solid Native's, docs/diagnostics.md)
   * fails, unless it allowed it with `allowDiagnostics`. Advisory ones never fail. Default `"off"`.
   */
  diagnostics?: "fail" | "off";
}): Plugin[];
