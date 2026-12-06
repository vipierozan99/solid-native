import { defineConfig } from "vitest/config";

// Scenario tests on a device (docs/testing.md, L3): `pnpm test:e2e`. The example app's debug
// build must be installed, Metro running, and one device attached (or ANDROID_SERIAL set).
export default defineConfig({
  test: {
    include: ["apps/example/e2e/**/*.e2e.ts"],
    globalSetup: ["apps/example/e2e/driver/global-setup.ts"],
    // One device: one test at a time.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
