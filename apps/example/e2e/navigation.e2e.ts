import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// The playground (Playground.tsx) is a native stack: the menu, and each demo pushed above it with
// a native header. Every demo has to lead back to the menu, by the header's arrow and by Back.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

/** Every demo's id, read from DEMOS: a demo added there is tested without listing it here. */
const DEMO_IDS = [
  ...fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/Playground.tsx"), "utf8").matchAll(/^\s+id: "([\w-]+)",$/gm),
].map((m) => m[1]!);

/**
 * What a demo may keep busy while the test goes in and out: the benchmarks commit without end,
 * the loaders animate forever. The screen transition itself still counts.
 */
const ignore = ["commit", "animations", "layout transitions"];
const options = { ignore, timeout: 20_000 };

/** Demos that hide the playground's header (they have their own bars): Back only. */
const HEADERLESS = new Set(["tabs"]);

/** The header arrow's anchor: a view at the top of the screen's content. */
const anchor = (id: string) => (id === "stack" ? "inbox" : `screen-${id}`);

async function expectMenu(): Promise<void> {
  const [, height] = await app.screenSize();
  const menu = await app.query("playground");
  expect(menu.rect![1]).toBeLessThan(height);
  expect(menu.rect![1]).toBeGreaterThan(0);
}

test("the menu lists the demos", () => {
  expect(DEMO_IDS.length).toBeGreaterThan(20);
  expect(DEMO_IDS).toContain("stack");
});

test("every demo opens from the menu, and its header arrow or Back leads back to the menu", async () => {
  await app.open("menu");
  await expectMenu();
  for (const [i, id] of DEMO_IDS.entries()) {
    await app.reveal(`open-${id}`, options);
    await app.tap(`open-${id}`, options);
    expect(await app.queryAll(`screen-${id}`), id).toHaveLength(1);
    // Alternating, so both ways are covered across the demos (the next test does both on one).
    if (i % 2 === 0 && !HEADERLESS.has(id)) await app.headerBack(anchor(id), options);
    else await app.back(options);
    expect(await app.queryAll(`screen-${id}`), id).toEqual([]);
    await expectMenu();
  }
}, 600_000);

test("the stack demo's own stack pops first, then its first screen's arrow leaves the demo", async () => {
  await app.open("menu");
  await app.reveal("open-stack", options);
  await app.tap("open-stack");
  await app.tap("open-message-1");
  expect(await app.queryAll("message-1")).toHaveLength(1);
  await app.headerBack("message-1");
  expect(await app.queryAll("message-1")).toEqual([]);
  expect(await app.queryAll("inbox")).toHaveLength(1);
  await app.headerBack("inbox");
  expect(await app.queryAll("screen-stack")).toEqual([]);
  await expectMenu();
});

test("a demo opened directly (--es screen <id>) has the menu under it", async () => {
  await app.open("basics");
  expect(await app.queryAll("playground")).toEqual([]);
  await app.headerBack("screen-basics");
  await expectMenu();

  await app.open("transitions");
  await app.back(options);
  await expectMenu();
  // At the menu, Back is the system's: the app goes to the background.
  await app.back({ wait: false });
});
