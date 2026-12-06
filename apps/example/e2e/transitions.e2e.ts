import { afterAll, beforeAll, expect, test } from "vitest";
import { App, type TestNode } from "./driver/app";
import { hex } from "./driver/image";
import type { Rect, StartEvent, Trace } from "./driver/trace";

// The Transitions demo's tabs (TransitionsDemo.tsx, docs/transitions.md), driven by taps:
// `--es scenario <tab>:manual` opens a tab without its timer.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const COLORS = ["#e53e3e", "#dd6b20", "#d69e2e", "#38a169", "#319795", "#3182ce", "#805ad5", "#d53f8c"];

async function node(testID: string): Promise<TestNode & { rect: Rect }> {
  const found = await app.query(testID);
  expect(found.rect, `${testID} has a layout`).toBeTruthy();
  return found as TestNode & { rect: Rect };
}

async function y(testID: string): Promise<number> {
  return (await node(testID)).rect[1];
}

function only<T>(list: T[], what = "events"): T {
  expect(list, what).toHaveLength(1);
  return list[0]!;
}

/** `tag`'s one flight: a frame transition on its own clock, from `from` to where it landed. */
function expectMoved(trace: Trace, tag: number, by: { dy?: number; dh?: number }): StartEvent {
  const start = only(trace.starts(tag), `starts of ${tag}`);
  expect(start).toMatchObject({ kind: "frame", shared: false, lifted: false, retarget: false });
  expect(start.to[1] - start.from[1]).toBeCloseTo(by.dy ?? 0, 0);
  expect(start.to[3] - start.from[3]).toBeCloseTo(by.dh ?? 0, 0);
  const end = only(trace.ends(tag), `ends of ${tag}`);
  expect(end.landed).toBe(true);
  expect(end.view!.frame[1]).toBeCloseTo(start.to[1], 1);
  expect(end.view!.frame[3]).toBeCloseTo(start.to[3], 1);
  return start;
}

/** What `fn` changed in the animator's counters. */
async function statsOf(fn: () => Promise<void>): Promise<Record<string, number>> {
  const before = await app.probe("layoutTransitions");
  await fn();
  const after = await app.probe("layoutTransitions");
  return Object.fromEntries(Object.entries(after).map(([key, value]) => [key, value - (before[key] ?? 0)]));
}

async function expectSettled(): Promise<void> {
  const stats = await app.probe("layoutTransitions");
  expect(stats.animating).toBe(0);
  expect(stats.reflowing).toBe(0);
}

test("list: rows slide out of the way of an added row, close up after a removed one, and swap on reverse", async () => {
  await app.open("transitions", "list:manual");
  const rows = await Promise.all([1, 2, 3, 4].map((i) => node(`row-${i}`)));
  const step = rows[1]!.rect[1] - rows[0]!.rect[1]; // a row and its margin: 64 dp

  await app.startTrace();
  await app.tap("add");
  let trace = await app.takeTrace();
  for (const row of rows) expectMoved(trace, row.tag, { dy: step });
  expect(await y("row-5")).toBeCloseTo(rows[0]!.rect[1], 1);

  // The second row, row 1, exits as a ghost (Solid removed it; native still draws it), then goes.
  await app.tap("remove", { wait: false });
  const ghost = await app.waitFor("row-1", (n) => n.removed, { timeout: 2000 });
  expect(ghost.tag).toBe(rows[0]!.tag);
  await app.idle();
  expect(await app.queryAll("row-1")).toEqual([]);
  trace = await app.takeTrace();
  for (const row of rows.slice(1)) expectMoved(trace, row.tag, { dy: -step });

  // [5, 2, 3, 4] reversed: the outer two swap three places, the inner two one.
  const before = await Promise.all([5, 2, 3, 4].map((i) => node(`row-${i}`)));
  await app.tap("reverse");
  trace = await app.takeTrace();
  before.forEach((row, i) => {
    const mirror = before[before.length - 1 - i]!;
    expectMoved(trace, row.tag, { dy: mirror.rect[1] - row.rect[1] });
  });
  expect(await y("row-4")).toBeCloseTo(before[0]!.rect[1], 1);
  await expectSettled();
});

test("accordion: frame mode grows the card, position mode snaps its size and slides, reflow lays it out each frame", async () => {
  await app.open("transitions", "accordion:manual");
  const closed = await node("card-0");
  const below = await Promise.all(["card-1", "card-2", "card-3", "accordion-footer"].map(node));

  // Frame (the default): the card's frame grows, everything below slides down as far.
  await app.startTrace();
  await app.tap("card-0-header");
  let trace = await app.takeTrace();
  const open = await node("card-0");
  const grown = open.rect[3] - closed.rect[3];
  expect(grown).toBeGreaterThan(100);
  expectMoved(trace, closed.tag, { dh: grown });
  for (const n of below) expect((await node(n.testID!)).rect[1] - n.rect[1]).toBeCloseTo(grown, 0);
  for (const n of below.slice(0, 2)) expectMoved(trace, n.tag, { dy: grown });

  // Position only: card 1 opens at its new size at once and slides up as card 0 closes.
  const card1 = await node("card-1");
  await app.tap("card-1-header");
  trace = await app.takeTrace();
  const start = only(trace.starts(card1.tag));
  const frames = trace.frames(card1.tag);
  expect(frames.length).toBeGreaterThan(5);
  for (const frame of frames) expect(frame.rect[3]).toBeCloseTo(start.to[3], 1);
  expect(frames[0]!.rect[1]).toBeGreaterThan(start.to[1] + 50);
  // Card 0, in frame mode, shrinks through sizes between.
  const shrinking = trace.frames(closed.tag).map((f) => f.rect[3]);
  expect(shrinking.some((h) => h > closed.rect[3] + 10 && h < open.rect[3] - 10)).toBe(true);

  // Reflow: card 3's size goes through layout every frame (no frame animation of its own).
  const card3 = await node("card-3");
  const stats = await statsOf(() => app.tap("card-3-header"));
  expect(stats.reflows).toBe(1);
  expect(stats.reflowFrames).toBeGreaterThan(3);
  trace = await app.takeTrace();
  expect(trace.starts(card3.tag).filter((s) => s.to[3] !== s.from[3])).toEqual([]);
  expect((await node("card-3")).rect[3]).toBeCloseTo(open.rect[3], 0);
  const footer = await node("accordion-footer");
  expect(footer.rect[1]).toBeGreaterThan((await node("card-3")).rect[1] + open.rect[3]);
  await expectSettled();
});

test("shared: a tile morphs into the detail over everything, and back into its slot", async () => {
  await app.open("transitions", "shared:manual");
  const tile = await node("tile-2");
  await app.startTrace();
  await app.tap("open-tile-2");
  let trace = await app.takeTrace();
  const detail = await node("detail-tile");
  const open = only(trace.starts(detail.tag));
  expect(open).toMatchObject({ kind: "morph", shared: true, lifted: true, driver: "clock" });
  expect(open.from.slice(2)).toEqual([expect.closeTo(tile.rect[2], 0), expect.closeTo(tile.rect[3], 0)]);
  expect(trace.overlays().map((o) => o.children)).toEqual([[detail.tag], []]);
  const landed = only(trace.ends(detail.tag));
  expect(landed).toMatchObject({ landed: true, view: { transformIdentity: true, opacity: 1 } });

  await app.tap("close-detail");
  trace = await app.takeTrace();
  const back = only(trace.starts(tile.tag));
  expect(back).toMatchObject({ kind: "morph", shared: true, lifted: true });
  expect(back.from[3]).toBeCloseTo(detail.rect[3], 0);
  expect(trace.overlays().map((o) => o.children)).toEqual([[tile.tag], []]);
  expect(only(trace.ends(tile.tag))).toMatchObject({ landed: true, view: { transformIdentity: true, opacity: 1 } });
  expect(await app.queryAll("detail-tile")).toEqual([]);

  // The tile is back in its slot, drawn: its color fills the rect (but the rounded corners).
  const image = (await app.screenshot()).crop(...app.toPixels(tile.rect));
  expect(image.count(hex(COLORS[2]!))).toBeGreaterThan(0.95 * image.width * image.height);
  await expectSettled();
});

test("presence: popLayout lets the old one go out of the flow, sync keeps both, wait holds the new one", async () => {
  await app.open("transitions", "presence:manual");
  const footerY = await y("popLayout-footer");
  const first = await y("popLayout-1");
  await app.tap("next", { wait: false });
  await app.waitFor("wait-1", (n) => n.removed, { timeout: 2000 });

  // While the old ones fade out (500 ms).
  const [pop1, pop2] = [await node("popLayout-1"), await node("popLayout-2")];
  expect(pop1.removed).toBe(true);
  expect(pop2.rect[1]).toBeCloseTo(first, 0); // in the old one's place: the ghost is out of the flow
  expect(await y("popLayout-footer")).toBeCloseTo(footerY, 0);

  const [sync1, sync2] = [await node("sync-1"), await node("sync-2")];
  expect(sync1.removed).toBe(true);
  expect(sync2.rect[1]).toBeGreaterThan(sync1.rect[1] + sync1.rect[3] - 1); // below it: both in the flow
  expect(await y("sync-footer")).toBeGreaterThan(footerY + 50);

  const wait2 = await app.query("wait-2");
  expect(wait2.rect).toBeNull(); // held: built, not mounted yet
  expect(await y("wait-footer")).toBeCloseTo(footerY, 0);

  await app.idle();
  for (const mode of ["popLayout", "sync", "wait"]) {
    expect(await app.queryAll(`${mode}-1`)).toEqual([]);
    expect(await y(`${mode}-2`)).toBeCloseTo(first, 0);
    expect(await y(`${mode}-footer`)).toBeCloseTo(footerY, 0);
  }
  await expectSettled();
});

test("interactive: a long drag opens the card along the drag's progress, a short one springs back", async () => {
  await app.open("transitions", "interactive:manual");
  const card = await node("drag-card");
  expect(card.text).toBe("Closed");
  const [x, cy, w, h] = card.rect;

  await app.startTrace();
  await app.swipe(x + w / 2, cy + h / 2, 0, 250, 600);
  const trace = await app.takeTrace();
  expect(only(trace.starts(card.tag))).toMatchObject({ kind: "frame", driver: "progress" });
  expect(only(trace.starts((await node("drag-below")).tag)).driver).toBe("progress");
  const open = await node("drag-card");
  expect(open.text).toBe("Open");
  expect(open.rect[3]).toBeCloseTo(320, 0);

  // 50 dp is 25% of the way: under 40%, it goes back, and the state flips back.
  await app.swipe(x + w / 2, cy + 100, 0, -50, 300);
  const back = await node("drag-card");
  expect(back.text).toBe("Open");
  expect(back.rect[3]).toBeCloseTo(320, 0);
  await expectSettled();
});

test("config: a transition's config survives what native does to the view (decisions 25 and 26)", async () => {
  // A's opacity animates forever on the UI thread: idle leaves that out.
  const ignore = ["animations"];
  await app.open("transitions", "config:manual", { ignore });
  const steps: [string, number][] = [
    ["resize-a", 0], // no config yet
    ["config-a", 0], // a config in a commit of its own
    ["resize-a", 1],
    ["resize-b", 1],
    ["toggle-b", 1], // B deleted natively: D moves up
    ["toggle-b", 1], // B inserted again: D moves down
    ["resize-b", 1], // B's config survived its re-insertion
    ["config-c", 0], // C gets `layout` once built
    ["resize-c", 1],
    ["grow-d", 1], // a Text whose text grows
  ];
  const started: number[] = [];
  for (const [button] of steps) started.push((await statsOf(() => app.tap(button, { ignore }))).started!);
  expect(started).toEqual(steps.map(([, n]) => n));
});

test("keyframes: an entering view goes through its keyframes to the last one; an exit leaves, the rest close up", async () => {
  await app.open("transitions", "keyframes:manual");
  await app.tap("add");
  await app.tap("add");
  // Its last keyframe's color, green; the first one's purple is gone.
  const first = await node("keyframes-1");
  const image = (await app.screenshot()).crop(...app.toPixels(first.rect));
  expect(image.count(hex("#38a169"))).toBeGreaterThan(0.8 * image.width * image.height);
  expect(image.count(hex("#805ad5"))).toBe(0);

  const second = await node("keyframes-2");
  await app.startTrace();
  await app.tap("remove");
  expect(await app.queryAll("keyframes-1")).toEqual([]);
  expectMoved(await app.takeTrace(), second.tag, { dy: first.rect[1] - second.rect[1] });
  await expectSettled();
});
