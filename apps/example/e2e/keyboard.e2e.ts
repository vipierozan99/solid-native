import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// The Keyboard demo (KeyboardDemo.tsx, docs/animated.md "Keyboard"): the messages sit in a
// KeyboardGestureArea, so a finger dragged down over them closes the keyboard.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const height = (text: string) => Number(/keyboard (\d+) dp/.exec(text)?.[1] ?? NaN);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Taps the composer and waits for the keyboard to finish opening; its height. The emulator's
 * Gboard must show its soft keyboard (docs/testing.md, "Devices").
 */
async function openKeyboard(): Promise<number> {
  await app.tap("message", { ignore: ["animations"] });
  await app.waitFor("keyboard-height", (n) => height(n.text) > 100);
  for (let last = -1; ; await sleep(150)) {
    const now = height((await app.query("keyboard-height")).text);
    if (now === last) return now;
    last = now;
  }
}

test("swiping down over the messages drags the keyboard shut", async () => {
  await app.open("keyboard");
  expect(await openKeyboard()).toBeGreaterThan(100);

  // From the list's top, down past where the keyboard starts: the finger reaches the keyboard and
  // drags it.
  const list = await app.query("messages");
  const [x, y, w] = list.rect!;
  const [, screen] = await app.screenSize();
  await app.swipe(x + w / 2, y + 20, 0, screen - y - 40, 900, { ignore: ["animations"] });
  const closed = await app.waitFor("keyboard-height", (n) => height(n.text) === 0);
  expect(height(closed.text)).toBe(0);
});

test("a short drag that doesn't reach the keyboard leaves it open", async () => {
  await app.open("keyboard");
  const open = await openKeyboard();
  const list = await app.query("messages");
  const [x, y, w] = list.rect!;
  await app.swipe(x + w / 2, y + 20, 0, 60, 400, { ignore: ["animations"] });
  await sleep(800);
  expect(height((await app.query("keyboard-height")).text)).toBe(open);
});
