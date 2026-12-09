import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// Core's components as native draws them (ComponentsDemo.tsx).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

test("Button draws its title in uppercase, as Android's, and keeps the title's case for queries", async () => {
  await app.open("components");
  await app.reveal("rnButton");
  await app.adb.adb("shell", "uiautomator", "dump", "/sdcard/components.xml");
  const xml = await app.adb.adb("shell", "cat", "/sdcard/components.xml");
  const texts = [...xml.matchAll(/ text="([^"]*)"/g)].map((m) => m[1]);
  expect(texts).toContain("BUTTON");
  expect(texts).not.toContain("Button");
  // The agent reads Solid's tree: the title as written (textTransform draws it uppercase).
  expect((await app.query("rnButton")).text).toBe("Button");
});
