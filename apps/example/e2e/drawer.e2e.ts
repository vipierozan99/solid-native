import { afterAll, beforeAll, test } from "vitest";
import { App } from "./driver/app";

// The drawer navigator (DrawerDemo.tsx, docs/navigation.md "Drawer"): a native stack in each
// screen, with a menu button in its header.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const state = (page: string, open: boolean) =>
  app.waitFor(
    `${page}-state`,
    (n) => n.text === (open ? "Drawer open" : "Drawer closed"),
  );

test("the menu button opens the drawer, an item navigates and closes it", async () => {
  await app.open("drawer");
  await state("inbox-page", false);
  await app.tap("menu-inbox");
  await state("inbox-page", true);
  await app.tap("drawer-item-starred");
  await app.waitFor("starred-page");
  await state("starred-page", false);
});

test("a swipe from the left edge opens it; the overlay and Back close it", async () => {
  await app.open("drawer");
  const [width, height] = await app.screenSize();
  // Inside the demo's 48 dp edge, clear of the system's back gesture (about 30 dp here).
  await app.swipe(40, height / 2, width * 0.7, 0, 400, { wait: false });
  await state("inbox-page", true);
  await sleep(400);
  // The overlay, right of the panel.
  await app.tapAt(width - 20, height / 2, { ignore: ["animations"] });
  await state("inbox-page", false);

  await app.tap("inbox-page-toggle");
  await state("inbox-page", true);
  await app.back();
  await state("inbox-page", false);
});

test("navigate() from a screen switches screens, with params", async () => {
  await app.open("drawer");
  await app.tap("menu-inbox");
  await app.tap("drawer-item-settings");
  await app.waitFor("settings-section", (n) => n.text === "Section: general");
  await app.tap("menu-settings");
  await app.tap("drawer-item-inbox");
  await app.tap("inbox-page-settings");
  await app.waitFor(
    "settings-section",
    (n) => n.text === "Section: notifications",
  );
});
