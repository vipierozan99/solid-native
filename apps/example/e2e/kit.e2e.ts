import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";
import { hex } from "./driver/image";

// RN's Touchables and Button in core (ComponentsDemo.tsx), and @solid-native/bottom-sheet
// (SheetDemo.tsx, docs/bottom-sheet.md).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("Touchables and Button press", async () => {
  await app.open("components");
  for (const [id, event] of [
    ["touchOpacity", "opacity"],
    ["touchHighlight", "highlight"],
    ["touchPlain", "plain"],
    ["rnButton", "button"],
  ] as const) {
    await app.reveal(id);
    await app.tap(id);
    expect((await app.query("events")).text.startsWith(event)).toBe(true);
  }
});

const state = async () => (await app.query("sheetState")).text;
/** The sheet's top, in dp. */
const sheetTop = async () => (await app.query("bs-sheet")).rect![1];

test("the bottom sheet snaps from buttons, drags, flings, and closes from its backdrop", async () => {
  await app.open("sheet");
  expect(await state()).toContain("peek");
  const [, screen] = await app.screenSize();
  const peek = await sheetTop();
  expect(screen - peek).toBeGreaterThan(40);

  await app.tap("openHalf", { ignore: ["animations"] });
  await app.waitFor("sheetState", (n) => n.text.includes("half"));
  await sleep(500);
  const half = await sheetTop();
  expect(peek - half).toBeGreaterThan(150);

  // A slow drag up from the sheet's top, past the middle of half and open: it snaps open.
  await app.swipe(200, half + 20, 0, -400, 800, { wait: false });
  await app.waitFor("sheetState", (n) => n.text.includes("open"));

  // The backdrop above the sheet closes it.
  await sleep(500);
  const backdrop = (await app.query("bs-backdrop")).rect!;
  await app.tapAt(200, backdrop[1] + 40, { ignore: ["animations"] });
  await app.waitFor("sheetState", (n) => n.text.includes("closed"));

  // From closed, a button, then a quick fling down past peek closes it again.
  await app.tap("openHalf", { ignore: ["animations"] });
  await app.waitFor("sheetState", (n) => n.text.includes("half"));
  await sleep(500);
  await app.swipe(200, (await sheetTop()) + 20, 0, 260, 120, { ignore: ["animations"] });
  await app.waitFor("sheetState", (n) => n.text.includes("closed"));
});

test("the sheet drags and springs while JS is blocked", async () => {
  await app.open("sheet");
  const top = await sheetTop();
  await app.tap("block", { wait: false });
  await sleep(300);
  // JS is blocked: read the screen, not the tree.
  const before = await app.screenshot();
  // From the peeking sheet's top (its handle), clear of the system's gesture area at the bottom.
  await app.swipe(200, top + 15, 0, -500, 400, { wait: false });
  await sleep(600);
  const after = await app.screenshot();
  // The white sheet now covers more of the screen.
  const white = (image: typeof before) => image.count(hex("#ffffff"), 6);
  expect(white(after)).toBeGreaterThan(white(before) * 1.3);
  await sleep(2500);
});
