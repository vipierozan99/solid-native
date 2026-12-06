// Bundles the app for Android (dev and release) and fails if React or LogBox code made it in.
// React must never load (docs/architecture.md §14): ReactFabric would take over Fabric's single
// event handler, and AppRegistry/LogBox would render through React.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = createRequire(join(appDir, "package.json")).resolve("@react-native-community/cli/build/bin.js");
const outDir = mkdtempSync(join(tmpdir(), "solid-native-bundle-"));

// Strings that only appear in the code of what must stay out.
const FORBIDDEN = {
  "react (core)": "react.transitional.element",
  "ReactFabric renderer": "getInspectorDataForViewAtPoint",
  "LogBox data": "isLogBoxInstalled",
};

let failed = false;
try {
  for (const dev of ["true", "false"]) {
    const bundle = join(outDir, `android-dev-${dev}.js`);
    execFileSync(
      process.execPath,
      [cli, "bundle", "--entry-file", "index.js", "--platform", "android", "--dev", dev, "--minify", "false", "--bundle-output", bundle],
      { cwd: appDir, stdio: ["ignore", "ignore", "inherit"] },
    );
    const code = readFileSync(bundle, "utf8");
    const found = Object.entries(FORBIDDEN).filter(([, marker]) => code.includes(marker));
    console.log(`dev=${dev}: ${(code.length / 1024).toFixed(0)} KiB, ${found.length ? "FOUND " + found.map(([n]) => n).join(", ") : "React-free"}`);
    failed ||= found.length > 0;
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
