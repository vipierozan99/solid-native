import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import { App, type TestDiagnostic } from "./driver/app";

// The dev diagnostics on a device (docs/diagnostics.md): each mistake in DiagnosticsDemo.tsx
// raises its code, located at the JSX that made it, on the console (logcat) and in the dev
// overlay's badge; the same things done right raise nothing; and the playground's demos raise
// no warning. The checks that need real layout (a list's size, an image's, a touch target's in
// dp) and real frames run only here: the unit tests fake them.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const here = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = fs.readFileSync(path.resolve(here, "../src/DiagnosticsDemo.tsx"), "utf8").split("\n");

/** Where the source-names pass says `jsx` is written: the line and column of the line holding it. */
function locOf(jsx: string): string {
  const line = SOURCE.findIndex((l) => l.includes(jsx));
  if (line < 0) throw new Error(`Not in DiagnosticsDemo.tsx: ${jsx}`);
  return `src/DiagnosticsDemo.tsx:${line + 1}:${SOURCE[line]!.indexOf(jsx) + 1}`;
}

/** The scenario's diagnostics, once `until` finds one (some come after a layout or frames). */
async function diagnosticsUntil(code: string, timeout = 5_000): Promise<TestDiagnostic[]> {
  const seen: TestDiagnostic[] = [];
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    seen.push(...(await app.diagnostics()));
    if (seen.some((d) => d.code === code)) return seen;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`No ${code} after ${timeout} ms; got ${JSON.stringify(seen.map((d) => d.code))}.`);
}

const CASES: { scenario: string; code: string; severity: "warn" | "info"; jsx: string; tap?: boolean; message: RegExp }[] = [
  { scenario: "color", code: "SN_INVALID_COLOR", severity: "warn", jsx: `<View testID="target" style={{ width: 80, height: 80, backgroundColor: "blu"`, message: /"blu"/ },
  { scenario: "style-key", code: "SN_UNKNOWN_STYLE_KEY", severity: "warn", jsx: `<View testID="target" style={{ width: 80, height: 80, backgroundColour`, message: /backgroundColor/ },
  { scenario: "handler", code: "SN_HANDLER_NOT_FUNCTION", severity: "warn", jsx: `<Pressable testID="target" onPress={"save"`, tap: true, message: /onPress got "save"/ },
  { scenario: "touch-target", code: "SN_SMALL_TOUCH_TARGET", severity: "info", jsx: `<Pressable testID="target" onPress={() => {}} style={{ width: 24`, tap: true, message: /24 × 24|24x24|24/ },
  { scenario: "image", code: "SN_IMAGE_NO_SIZE", severity: "warn", jsx: `<Image testID="target"`, message: /width|height/ },
  { scenario: "list", code: "SN_LIST_NOT_VIRTUALIZED", severity: "warn", jsx: `<List testID="target"`, message: /./ },
  { scenario: "text-input-value", code: "SN_TEXT_INPUT_VALUE", severity: "warn", jsx: `<TextInput testID="target"`, message: /defaultValue/ },
  { scenario: "every-frame", code: "SN_PROP_EVERY_FRAME", severity: "info", jsx: `<View testID="animated"`, message: /opacity/ },
  { scenario: "untracked", code: "STRICT_READ_UNTRACKED", severity: "warn", jsx: `<Label text=`, message: /./ },
];

for (const c of CASES) {
  test(`${c.scenario}: ${c.code}, at the JSX that made it`, async () => {
    await app.open("diagnostics", c.scenario);
    if (c.tap) await app.tap("target");
    const events = await diagnosticsUntil(c.code);
    const event = events.find((d) => d.code === c.code)!;
    expect(event.severity).toBe(c.severity);
    expect(event.message).toMatch(c.message);
    expect(event.loc).toBe(locOf(c.jsx));
    expect(event.ownerPath).toEqual(expect.arrayContaining(["<DiagnosticsDemo>"]));
    // Nothing else: one mistake, one diagnostic.
    expect(events.map((d) => d.code)).toEqual([c.code]);
  });
}

test("done right, nothing is raised: a sized list, a sized image, 48 dp targets, a hitSlop", async () => {
  await app.open("diagnostics", "ok");
  await app.tap("target");
  await app.tap("slop");
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(await app.diagnostics()).toEqual([]);
});

test("a warning prints to the console with its place and docs link, and an advisory one at info level; the overlay stays shut", async () => {
  await app.adb.adb("logcat", "-c");
  await app.open("diagnostics", "color");
  await diagnosticsUntil("SN_INVALID_COLOR");
  const warnings = await app.adb.adb("logcat", "-d", "-s", "ReactNativeJS:W");
  expect(warnings).toContain("[SN_INVALID_COLOR]");
  expect(warnings).toContain(`at ${locOf(`<View testID="target" style={{ width: 80, height: 80, backgroundColor: "blu"`)}`);
  expect(warnings).toContain("guide/diagnostics/#sn_invalid_color");
  // Warnings are for the console and devtools: nothing is drawn over the app.
  expect(await app.queryAll("devOverlay")).toEqual([]);

  await app.adb.adb("logcat", "-c");
  await app.open("diagnostics", "touch-target");
  await app.tap("target");
  await diagnosticsUntil("SN_SMALL_TOUCH_TARGET");
  const all = await app.adb.adb("logcat", "-d", "-s", "ReactNativeJS:I");
  expect(all).toMatch(/ I ReactNativeJS: \[SN_SMALL_TOUCH_TARGET\]/);
  expect(await app.adb.adb("logcat", "-d", "-s", "ReactNativeJS:W")).not.toContain("SN_SMALL_TOUCH_TARGET");
});

/** Every playground demo's id, as navigation.e2e.ts reads them. */
const DEMO_IDS = [...fs.readFileSync(path.resolve(here, "../src/Playground.tsx"), "utf8").matchAll(/^\s+id: "([\w-]+)",$/gm)].map((m) => m[1]!);
const ignore = ["commit", "animations", "layout transitions"];

test("the playground's demos raise no warning when opened", async () => {
  await app.open("menu");
  const found: Record<string, TestDiagnostic[]> = {};
  const opening = await app.diagnostics();
  if (opening.some((d) => d.severity !== "info")) found.menu = opening;
  for (const id of DEMO_IDS) {
    await app.reveal(`open-${id}`, { ignore, timeout: 20_000 });
    await app.tap(`open-${id}`, { ignore, timeout: 20_000 });
    await app.back({ ignore, timeout: 20_000 });
    const warnings = (await app.diagnostics()).filter((d) => d.severity !== "info");
    if (warnings.length) found[id] = warnings;
  }
  expect(found).toEqual({});
}, 600_000);
