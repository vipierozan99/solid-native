import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// The native stack's header views (StackDemo.tsx, docs/navigation.md "Header"): a button and a
// search bar in the inbox's header, a toggle in the message's.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("a header button pushes, and a header button's state follows a signal", async () => {
  await app.open("stack");
  await app.tap("header-compose");
  await app.waitFor("compose-screen");
  await app.back();
  await app.waitFor("inbox");
  await app.tap("open-message-2");
  await app.waitFor("message-2");
  expect((await app.query("header-star")).text).toBe("☆");
  await app.tap("header-star");
  expect((await app.query("header-star")).text).toBe("★");
});

test("the search bar opens from its icon and filters the inbox as you type", async () => {
  await app.open("stack");
  const [width] = await app.screenSize();
  const [, y, , h] = (await app.query("header-compose")).rect!;
  // The search icon: the toolbar's last action, at its end.
  await app.tapAt(width - 26, y + h / 2, { wait: false });
  await sleep(800);
  execFileSync("adb", ["shell", "input", "text", "grace"]);
  await app.waitFor("inbox-count", (n) => n.text.includes('matching "grace"'));
  expect((await app.query("inbox-count")).text).toMatch(/^3 messages/);
  // Back closes the keyboard, then the search bar, natively (JS doesn't see these), which clears it.
  await app.back({ wait: false });
  await sleep(500);
  await app.back({ wait: false });
  await app.waitFor("inbox-count", (n) => n.text.startsWith("12 messages"));
});
