import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// Refs on the UI thread (RefsDemo.tsx, docs/animated.md "Refs"): scrollTo and measure from a tap
// gesture's worklet, and a list's offset as a UI value (createScrollOffset), mirrored to a text
// and read synchronously from a Pressable's onPress (readOnUI).

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

test("a worklet scrolls the list with scrollTo, and the offset follows", async () => {
  await app.open("refs");
  expect((await app.query("refs-offset")).text).toBe("offset 0");
  const list = await app.query("refs-list");
  await app.tap("refs-jump");
  const offset = await app.waitFor("refs-offset", (n) => n.text === "offset 1200");
  expect(offset.text).toBe("offset 1200");
  // Row 20 (60 dp a row) is at the list's top now.
  const row = await app.query("refs-row-20");
  expect(row.rect![1]).toBeCloseTo(list.rect![1], 0);
});

test("a user's scroll moves the offset too", async () => {
  await app.open("refs");
  const list = await app.query("refs-list");
  const [x, y, w, h] = list.rect!;
  await app.swipe(x + w / 2, y + h * 0.8, 0, -200, 600);
  const offset = await app.waitFor("refs-offset", (n) => n.text !== "offset 0");
  expect(Number(offset.text.split(" ")[1])).toBeGreaterThan(100);
});

test("a worklet measures a view with measure", async () => {
  await app.open("refs");
  const box = await app.query("refs-box");
  await app.tap("refs-measure");
  const [x, y] = box.rect!;
  const measured = await app.waitFor("refs-measured", (n) => n.text !== "not measured");
  expect(measured.text).toBe(`80x40 at ${Math.round(x)},${Math.round(y)}`);
});

test("JS reads the offset synchronously with readOnUI", async () => {
  await app.open("refs");
  await app.tap("refs-read");
  expect((await app.waitFor("refs-read-value", (n) => n.text !== "not read")).text).toBe("read 0");
  const list = await app.query("refs-list");
  const [x, y, w, h] = list.rect!;
  await app.swipe(x + w / 2, y + h * 0.8, 0, -200, 600);
  const shown = await app.waitFor("refs-offset", (n) => n.text !== "offset 0");
  // Settled: the mirrored offset stops changing.
  let last = shown.text;
  for (;;) {
    await new Promise((r) => setTimeout(r, 300));
    const now = (await app.query("refs-offset")).text;
    if (now === last) break;
    last = now;
  }
  await app.tap("refs-read");
  const read = await app.waitFor("refs-read-value", (n) => n.text !== "read 0");
  expect(read.text).toBe(`read ${last.split(" ")[1]}`);
});
