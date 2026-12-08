import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { isFramework } = require("../index.cjs");

/** A folder tree from `{ "a/package.json": {...} }`; returns its root. */
function tree(files: Record<string, object>): string {
  const root = mkdtempSync(path.join(process.env.CLAUDE_CODE_TMPDIR ?? tmpdir(), "frames-"));
  for (const [file, json] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), JSON.stringify(json));
  }
  return root;
}

describe("which stack frames the dev overlay collapses", () => {
  const root = tree({
    "package.json": { name: "my-app" },
    "packages/gestures/package.json": { name: "@vipierozan99/solid-native-gestures" },
    "packages/gestures/src/esm/package.json": { type: "module" },
    "packages/other/package.json": { name: "other-lib" },
  });
  const at = (file: string) => path.join(root, file);

  it("collapses every Solid Native package, wherever it lives", () => {
    expect(isFramework(at("packages/gestures/src/gesture.ts"))).toBe(true);
  });

  it("looks past a package.json without a name to the package's root", () => {
    expect(isFramework(at("packages/gestures/src/esm/index.js"))).toBe(true);
  });

  it("keeps the app's code and other workspace packages", () => {
    expect(isFramework(at("src/App.tsx"))).toBe(false);
    expect(isFramework(at("packages/other/index.js"))).toBe(false);
  });

  it("collapses anything under node_modules", () => {
    expect(isFramework(at("node_modules/react-native/index.js"))).toBe(true);
  });

  it("keeps a frame without a file", () => {
    expect(isFramework("")).toBe(false);
  });
});
