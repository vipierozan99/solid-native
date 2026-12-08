import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// Native tabs (TabsDemo.tsx, docs/navigation.md "Tabs"), and deep links into them (the playground's
// stack takes solidexample://demo/<id>, the tabs the next segment, the inbox's stack the rest).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const TABS = ["home", "inbox", "settings"];

/** Taps a tab's item in the native bar: the bar's items share the screen's width, ~70 dp up from the bottom. */
async function tapTab(name: string): Promise<void> {
  const [width, height] = await app.screenSize();
  const i = TABS.indexOf(name);
  await app.tapAt(((i + 0.5) * width) / TABS.length, height - 70);
}

/** Whether `testID` is laid out on screen (a hidden tab's content stays mounted, off screen or detached). */
async function onScreen(testID: string): Promise<boolean> {
  const [width, height] = await app.screenSize();
  const nodes = await app.queryAll(testID);
  return nodes.some((n) => n.rect !== null && n.rect[0] >= 0 && n.rect[0] < width && n.rect[1] >= 0 && n.rect[1] < height && n.rect[2] > 0);
}

test("the bar switches tabs, and a tab keeps its state while another is shown", async () => {
  await app.open("tabs");
  expect(await onScreen("tab-home-content")).toBe(true);
  await app.tap("home-tap");
  await app.tap("home-tap");
  await tapTab("inbox");
  expect(await onScreen("inbox")).toBe(true);
  await tapTab("home");
  expect((await app.query("home-count")).text).toBe("Taps: 2");
  // From JS: useTabs().select.
  await app.tap("go-settings");
  expect(await onScreen("tab-settings-content")).toBe(true);
});

test("Back pops the stack in a tab, then goes to the first tab, then leaves the demo", async () => {
  await app.open("tabs");
  await tapTab("inbox");
  await app.tap("open-message-1");
  expect(await app.queryAll("message-1")).toHaveLength(1);
  await app.back();
  expect(await app.queryAll("message-1")).toEqual([]);
  expect(await onScreen("inbox")).toBe(true);
  await app.back();
  expect(await onScreen("tab-home-content")).toBe(true);
  await app.back();
  expect(await app.queryAll("screen-tabs")).toEqual([]);
});

test("tapping the selected tab again pops its stack to the first screen", async () => {
  await app.open("tabs");
  await tapTab("inbox");
  await app.tap("open-message-2");
  await app.tap("next");
  expect(await app.queryAll("message-3")).toHaveLength(1);
  await tapTab("inbox");
  expect(await app.queryAll("message-2")).toEqual([]);
  expect(await app.queryAll("message-3")).toEqual([]);
  expect(await onScreen("inbox")).toBe(true);
});

test("a deep link opens the app on a tab's stack, with Back leading out through each level", async () => {
  await app.openURL("solidexample://demo/tabs/inbox/message/3");
  expect(await app.queryAll("message-3")).toHaveLength(1);
  await app.back();
  expect(await onScreen("inbox")).toBe(true);
  await app.back();
  expect(await onScreen("tab-home-content")).toBe(true);
  await app.back();
  expect(await app.queryAll("playground")).toHaveLength(1);
});

test("a link sent while the app runs navigates there", async () => {
  await app.open("menu");
  await app.sendURL("solidexample://demo/stack/message/5");
  expect(await app.queryAll("message-5")).toHaveLength(1);
  // Already in the stack: back to it, not pushed again.
  await app.sendURL("solidexample://demo/stack");
  expect(await app.queryAll("message-5")).toEqual([]);
  expect(await app.queryAll("inbox")).toHaveLength(1);
});

test("a NavigationContainer restores the tabs and the stack inside one (Home's Remount)", async () => {
  await app.open("tabs");
  await tapTab("inbox");
  await app.tap("open-message-1");
  expect(await onScreen("message-1")).toBe(true);
  await tapTab("home");
  // The tabs and everything in them are made again, from the state saved in memory.
  await app.tap("remount");
  expect(await onScreen("tab-home-content")).toBe(true);
  expect((await app.query("home-count")).text).toBe("Taps: 0");
  await tapTab("inbox");
  expect(await onScreen("message-1")).toBe(true);
  // The restored stack pops as one made by pushing.
  await app.back();
  expect(await app.queryAll("message-1")).toEqual([]);
  expect(await onScreen("inbox")).toBe(true);
});
