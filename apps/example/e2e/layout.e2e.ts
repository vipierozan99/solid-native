import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// Layout read and scrolling from JS (LayoutDemo.tsx): measureInWindow and measureLayout on a
// host ref, a ScrollView ref's scrollToEnd, scrollTo and flashScrollIndicators, and Text's
// onTextLayout.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const numbers = (text: string) => text.split(": ")[1]!.split(",").map(Number);

test("measureInWindow gives the view's place in the window, measureLayout its place in an ancestor", async () => {
  await app.open("js-layout");
  const box = (await app.query("layout-box")).rect!;
  const card = (await app.query("layout-card")).rect!;

  await app.tap("layout-measure-window");
  const [x, y, w, h] = numbers((await app.waitFor("layout-in-window", (n) => !n.text.includes("not"))).text);
  // The agent's rects are page coordinates; the window here is the whole screen.
  expect(x).toBeCloseTo(box[0], 0);
  expect(y).toBeCloseTo(box[1], 0);
  expect([w, h]).toEqual([80, 40]);

  await app.tap("layout-measure-card");
  const inCard = numbers((await app.waitFor("layout-in-card", (n) => !n.text.includes("not"))).text);
  // 16 dp of the card's padding, then the box's own 24 dp margin.
  expect(inCard).toEqual([Math.round(box[0] - card[0]), Math.round(box[1] - card[1]), 80, 40]);
  expect(inCard.slice(0, 2)).toEqual([40, 16]);
});

test("a ScrollView's ref scrolls to the end and back, and flashes its scroll bars", async () => {
  await app.open("js-layout");
  const list = (await app.query("layout-list")).rect!;
  await app.tap("layout-end");
  // The last row's bottom at the list's bottom.
  const last = await app.waitFor("layout-row-29", (n) => n.rect !== null && Math.abs(n.rect[1] + n.rect[3] - (list[1] + list[3])) < 1.5);
  expect(last.rect![1] + last.rect![3]).toBeCloseTo(list[1] + list[3], 0);
  expect(Number((await app.query("layout-offset")).text.split(" ")[1])).toBeGreaterThan(0);

  await app.tap("layout-top");
  await app.waitFor("layout-offset", (n) => n.text === "offset 0");
  expect((await app.query("layout-row-0")).rect![1]).toBeCloseTo(list[1], 0);

  // Nothing to see in a query; it mustn't throw or warn.
  await app.tap("layout-flash");
  expect(await app.diagnostics()).toEqual([]);
});

test("Text's onTextLayout reports its lines, and again when the text changes", async () => {
  await app.open("js-layout");
  expect((await app.waitFor("layout-lines", (n) => n.text !== "no layout yet")).text).toBe("1 lines: Short text");
  await app.tap("layout-toggle-text");
  const lines = await app.waitFor("layout-lines", (n) => !n.text.startsWith("1 "));
  const count = Number(lines.text.split(" ")[0]);
  expect(count).toBeGreaterThan(1);
  // The lines' text put together is the whole text.
  expect(lines.text.split(": ")[1]!.split(" | ").join(" ")).toBe("A longer text that wraps onto more than one line in two hundred dp");
});
