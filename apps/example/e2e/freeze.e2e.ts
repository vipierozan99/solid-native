import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// freezeOnBlur (docs/navigation.md, "Hidden screens"), with FreezeBench.tsx: a stack whose
// screens all show one signal, changed on 240 frames. The covered screens are frozen; the one
// that comes back on top shows the last value.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

/** The texts native shows now, from its accessibility tree (the agent reads JS's side, which a freeze doesn't hold back). */
async function nativeTexts(): Promise<string[]> {
  await app.adb.shell("uiautomator", "dump", "/sdcard/ui.xml");
  return [...(await app.adb.shell("cat", "/sdcard/ui.xml")).matchAll(/ text="([^"]*)"/g)].map((m) => m[1]!);
}

test("a frozen screen shows what changed while it was covered once it's on top again", async () => {
  await app.open("freeze", "2-freeze", { ignore: ["commit"] });
  await app.waitFor("freeze-tick-2", (n) => n.text === "tick 240", { timeout: 30_000 });
  expect(await nativeTexts()).toContain("tick 240");
  // The covered screens kept what native had when they froze; back on top, they get the rest.
  await app.back();
  expect((await app.query("freeze-tick-1")).text).toBe("tick 240");
  expect(await nativeTexts()).toContain("tick 240");
  await app.back();
  expect(await nativeTexts()).toContain("tick 240");
});
