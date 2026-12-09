import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// The stack's methods (StackDemo.tsx, docs/navigation.md "Stack"): navigate back to a screen in
// the stack, goBack from a nested stack's first screen, setParams and the header title made from
// them, and isFocused() counting the navigators around (TabsDemo.tsx).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const ignore = ["animations", "layout transitions"];

/** The texts native shows: the native header's title isn't in the agent's tree. */
async function nativeTexts(): Promise<string[]> {
  await app.adb.adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = await app.adb.adb("shell", "cat", "/sdcard/ui.xml");
  return [...xml.matchAll(/ text="([^"]*)"/g)].map((m) => m[1]!).filter(Boolean);
}

test("navigate goes back to the inbox already in the stack", async () => {
  await app.open("stack");
  await app.tap("open-message-1", { ignore });
  await app.waitFor("message-1");
  await app.tap("to-inbox", { ignore });
  await app.idle({ ignore });
  // Popped to it, not pushed: the message is gone, one inbox, and it's focused again.
  expect((await app.queryAll("message-1")).filter((n) => !n.removed)).toEqual([]);
  expect(await app.queryAll("inbox")).toHaveLength(1);
  expect((await app.query("inbox-focused")).text).toBe("Focused");
});

test("setParams changes the screen's params, and the header's title made from them", async () => {
  await app.open("stack");
  await app.tap("open-message-1", { ignore });
  await app.waitFor("message-1");
  expect(await nativeTexts()).toContain("Message 1");
  await app.tap("show-9", { ignore });
  await app.waitFor("message-9");
  await app.idle({ ignore });
  const texts = await nativeTexts();
  expect(texts).toContain("Message 9");
  expect(texts).not.toContain("Message 1");
});

test("goBack from the stack's first screen goes back in the stack around it (the menu)", async () => {
  await app.open("stack");
  await app.tap("inbox-back", { ignore });
  await app.idle({ ignore });
  const menu = await app.waitFor("playground", (n) => n.rect !== null && n.rect[0] >= 0 && n.rect[0] < 5);
  expect(menu.rect![0]).toBeLessThan(5);
});

test("isFocused counts the tabs: a stack screen in an unselected tab isn't focused", async () => {
  await app.open("tabs");
  expect((await app.query("home-focus")).text).toBe("focused, visit 1");
  await app.tap("go-settings", { ignore });
  await app.waitFor("home-focus", (n) => n.text === "not focused, visit 1");
  // The inbox tab's stack: mounted (tabs stay mounted), its first screen not focused while
  // another tab is selected.
  const inbox = await app.queryAll("inbox-focused");
  if (inbox.length > 0) expect(inbox[0]!.text).toBe("Not focused");
  const [width, height] = await app.screenSize();
  // Home's item in the native bar.
  await app.tapAt(width / 6, height - 70, { ignore });
  expect((await app.waitFor("home-focus", (n) => n.text.startsWith("focused"))).text).toBe("focused, visit 2");
});
