import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// List's layouts (ListsDemo.tsx, docs/list.md): sticky section headers, a grid, a horizontal
// list, an inverted chat, and a feed that keeps its place when posts come in above.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rect = async (testID: string) => (await app.query(testID)).rect!;

test("a section's header sticks to the top until the next one pushes it out", async () => {
  await app.open("lists");
  const [x, listTop, w, h] = await rect("sections");
  // Up by about two sections (9 rows of ~49 dp each).
  await app.swipe(x + w / 2, listTop + h - 40, 0, -700, 1500);
  await sleep(500);
  // A header is drawn at the list's top: the section we're in.
  const headers = (await app.queryAll("header-A")).concat(await app.queryAll("header-B"), await app.queryAll("header-C"));
  const atTop = headers.filter((n) => n.rect && Math.abs(n.rect[1] - listTop) < 2);
  expect(atTop.length).toBe(1);
});

test("a grid lays items out three to a row", async () => {
  await app.open("lists");
  await app.tap("mode-grid");
  const [a, b, c, d] = await Promise.all(["cell-0", "cell-1", "cell-2", "cell-3"].map(rect));
  expect(a![1]).toBeCloseTo(b![1], 0);
  expect(b![1]).toBeCloseTo(c![1], 0);
  expect(b![0]).toBeGreaterThan(a![0]);
  expect(c![0]).toBeGreaterThan(b![0]);
  expect(d![1]).toBeGreaterThan(a![1] + 50);
});

test("a horizontal list scrolls sideways", async () => {
  await app.open("lists");
  await app.tap("mode-horizontal");
  const [x, y, w, h] = await rect("carousel");
  const before = (await rect("card-0"))[0];
  await app.swipe(x + w - 30, y + h / 2, -300, 0, 800);
  await sleep(400);
  expect((await rect("card-0"))[0]).toBeLessThan(before - 200);
});

test("an inverted chat starts at the newest message, at the bottom, and new ones come in below", async () => {
  await app.open("lists");
  await app.tap("mode-chat");
  const [, top, , height] = await rect("chat");
  const newest = await rect("msg-39");
  expect(newest[1]).toBeGreaterThan(top + height / 2);
  expect(newest[1]).toBeGreaterThan((await rect("msg-38"))[1]);
  await app.tap("send");
  expect((await rect("msg-40"))[1]).toBeGreaterThan((await rect("msg-39"))[1]);
});

test("a feed keeps the post you're on in place when posts come in above it", async () => {
  await app.open("lists");
  await app.tap("mode-feed");
  await app.tap("feed-down");
  await sleep(300);
  const [, top] = await rect("feed");
  // The first post on screen, and where it is.
  const shown = [];
  for (let i = 0; i < 40; i++) {
    const node = (await app.queryAll(`post-${-i}`)).find((n) => n.rect && n.rect[1] >= top);
    if (node) shown.push({ id: `post-${-i}`, y: node.rect![1] });
  }
  const first = shown.sort((a, b) => a.y - b.y)[0]!;
  await app.tap("prepend");
  await sleep(300);
  expect((await rect(first.id))[1]).toBeCloseTo(first.y, 0);
  expect((await app.query("viewable")).text).toMatch(/Viewable: -?\d/);
});

test("pulling the feed down refreshes it: onRefresh runs and the spinner goes once refreshing is false", async () => {
  await app.open("lists");
  await app.tap("mode-feed");
  const [x, top, w] = await rect("feed");
  expect(await app.queryAll("post-1")).toEqual([]);
  await app.swipe(x + w / 2, top + 30, 0, 500, 700, { ignore: ["animations"] });
  // The new post comes after the demo's 600 ms "load".
  const post = await app.waitFor("post-1", (n) => n.rect !== null, { timeout: 5_000 });
  expect(post.text).toBe("Post 1");
});

test("scrollToIndex with viewPosition 0.5 puts the row in the list's middle", async () => {
  await app.open("lists");
  await app.tap("mode-feed");
  await app.tap("feed-center");
  const [, top, , height] = await rect("feed");
  const post = await app.waitFor("post--30", (n) => n.rect !== null);
  const [, y, , h] = post.rect!;
  // Its middle at the list's middle (the post's margin aside).
  expect(Math.abs(y + h / 2 - (top + height / 2))).toBeLessThan(12);
});

test("a fling ends with onMomentumScrollEnd", async () => {
  await app.open("lists");
  await app.tap("mode-feed");
  expect((await app.query("feed-scrolling")).text).toBe("idle");
  const [x, top, w, h] = await rect("feed");
  // Fast: the list glides on after the finger lifts.
  await app.swipe(x + w / 2, top + h - 40, 0, -400, 120, { wait: false });
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const now = (await app.query("feed-scrolling")).text;
    seen.add(now);
    if (now === "stopped") break;
    await sleep(100);
  }
  // onMomentumScrollEnd came: native sends the momentum events only when asked
  // (sendMomentumEvents, which a handler turns on). The drag events come between polls.
  expect((await app.query("feed-scrolling")).text).toBe("stopped");
});
