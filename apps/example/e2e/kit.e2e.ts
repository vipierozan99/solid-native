import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";
import { hex } from "./driver/image";

// RN's Button, ImageBackground and Image's statics in core (ComponentsDemo.tsx), and @vipierozan99/solid-native-bottom-sheet
// (SheetDemo.tsx, docs/bottom-sheet.md).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("Button presses", async () => {
  await app.open("components");
  for (const [id, event] of [
    ["rnButton", "button"],
  ] as const) {
    await app.reveal(id);
    await app.tap(id);
    expect((await app.query("events")).text.startsWith(event)).toBe(true);
  }
});

test("ImageBackground: the image fills the view, under its children", async () => {
  await app.open("components");
  await app.reveal("imageInfo");
  const image = await app.query("imageBackground");
  const text = await app.query("overImage");
  expect(image.name).toBe("RCTImageView");
  const [x, y, w, h] = image.rect!;
  expect(w).toBeGreaterThan(200);
  expect(h).toBeCloseTo(80, 0);
  // The text is centered in it, and drawn over it: the image's orange (the asset, repeated)
  // beside the text, white in the text.
  const [tx, ty, tw, th] = text.rect!;
  expect(tx + tw / 2).toBeCloseTo(x + w / 2, 0);
  expect(ty + th / 2).toBeCloseTo(y + h / 2, 0);
  const shot = await app.snapshot("imageBackground");
  expect(shot.count(hex("#dd6b20"), 6) / (shot.width * shot.height)).toBeGreaterThan(0.6);
  expect(shot.count(hex("#ffffff"), 40)).toBeGreaterThan(50);
});

test("Image.getSize, prefetch and queryCache, on the image loader", async () => {
  await app.open("components");
  await app.reveal("measureImage");
  await app.tap("measureImage");
  const info = await app.waitFor("imageInfo", (n) => n.text !== "Not measured");
  expect(info.text).toMatch(/^32x32, prefetched true, cache (memory|disk|disk\/memory)$/);
});

test("a disabled Pressable is disabled to screen readers (its accessibility node)", async () => {
  await app.open("components");
  await app.adb.shell("uiautomator", "dump", "/sdcard/ui.xml");
  const nodes = (await app.adb.shell("cat", "/sdcard/ui.xml")).split("><");
  const enabled = (id: string) => nodes.find((n) => n.includes(`resource-id="${id}"`))?.match(/ enabled="(\w+)"/)?.[1];
  expect(enabled("pressDisabled")).toBe("false");
  expect(enabled("press")).toBe("true");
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
