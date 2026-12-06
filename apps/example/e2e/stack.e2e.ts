import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { App, Trace } from "./driver/app";
import { hex, type Image } from "./driver/image";
import { expectImage } from "./driver/snapshots";
import type { EndEvent, TracedView } from "./driver/trace";

// The stack demo (StackDemo.tsx): each message's avatar has a sharedTransitionTag, so it flies
// between the inbox and the message screen, crossfading with its counterpart over the screens'
// slide (docs/transitions.md, decisions 28 to 31).

let app: App;
/** The inbox's avatar for message 1. */
let inbox: number;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

beforeEach(async () => {
  await app.open("stack");
  await app.waitFor("inbox");
  inbox = (await app.query("avatar-1")).tag;
});

/** The message screen's avatar for message 1, once it's pushed. */
async function messageAvatar(): Promise<number> {
  const tags = (await app.queryAll("avatar-1")).map((n) => n.tag).filter((tag) => tag !== inbox);
  expect(tags).toHaveLength(1);
  return tags[0]!;
}

/**
 * The crossfade's order (decision 29): the arriving view fades in over its counterpart, which
 * stays opaque until the last fifth, so two identical views never show through each other.
 */
function expectCrossfade(trace: Trace, tag: number): void {
  const frames = trace.frames(tag);
  expect(frames.length).toBeGreaterThan(10);
  let last = -1;
  for (const frame of frames) {
    const opacity = frame.view.opacity!;
    expect(opacity).toBeGreaterThanOrEqual(last - 1e-3);
    last = opacity;
    if (frame.partner && frame.t < 0.79) expect(frame.partner.view.opacity).toBeCloseTo(1, 3);
  }
  expect(last).toBe(1);
}

/** Every prop a flight sets, put back (decision 28): Android applies raw props as an update. */
function expectRestored(view: TracedView | undefined, opacity: number): void {
  expect(view).toBeDefined();
  expect(view!.transformIdentity).toBe(true);
  expect(view!.raw).toHaveProperty("transform");
  expect(view!.raw!.transform ?? null).toBeNull();
  expect(view!.raw!.opacity).toBe(opacity);
  expect(view!.opacity).toBe(opacity);
}

function only<T>(list: T[]): T {
  expect(list).toHaveLength(1);
  return list[0]!;
}

test("push: the avatar crossfades in over the inbox's, which lands back where it was", async () => {
  await app.startTrace();
  await app.tap("open-message-1");
  const trace = await app.takeTrace();
  const message = await messageAvatar();

  const start = only(trace.starts(message));
  expect(start).toMatchObject({ kind: "crossfade", shared: true, lifted: true, driver: "screen", partner: { tag: inbox, kept: false } });

  // In the overlay, the counterpart under the arriving view; empty once they land.
  const overlays = trace.overlays();
  expect(Trace.views(overlays[0]!)).toEqual([inbox, message]);
  expect(overlays.at(-1)!.children).toEqual([]);

  expectCrossfade(trace, message);
  const end = only(trace.ends(message));
  expect(end.landed).toBe(true);
  expectRestored(end.view, 1);
  // The inbox's avatar lands back in its slot hidden (JS shows it again when the flight ends).
  const back: EndEvent = only(trace.ends(inbox, message));
  expect(back.landed).toBe(true);
  expectRestored(back.view, 0);
});

test("pop: the avatar crossfades in over a copy of the popped screen's, and lands with its props", async () => {
  await app.tap("open-message-1");
  const message = await messageAvatar();
  await app.startTrace();
  await app.back();
  const trace = await app.takeTrace();

  const start = only(trace.starts(inbox));
  expect(start).toMatchObject({ kind: "crossfade", shared: true, lifted: true, driver: "screen", partner: { tag: message, kept: true } });

  // Fabric deleted the message screen's avatar: a copy of it flies, under the inbox's.
  const overlays = trace.overlays();
  const first = overlays[0]!;
  expect(Object.values(first.copies)).toEqual([message]);
  expect(Trace.views(first)).toEqual([message, inbox]);
  expect(overlays.at(-1)!.children).toEqual([]);

  expectCrossfade(trace, inbox);
  const end = only(trace.ends(inbox));
  expect(end.landed).toBe(true);
  expectRestored(end.view, 1);
  // The copy goes; it doesn't land anywhere.
  expect(only(trace.ends(message, inbox))).toMatchObject({ kept: true, landed: false });

  expect(await app.queryAll("message-1")).toHaveLength(0);
  const avatar = await app.query("avatar-1");
  expect(avatar.tag).toBe(inbox);
  expect(avatar.props.opacity ?? 1).toBe(1);
  expect((await app.probe("layoutTransitions")).animating).toBe(0);
});

/** Avatar 1's color (StackDemo's AVATAR_COLORS); avatars 6 and 11 have it too. */
const ORANGE = hex("#dd6b20");

/**
 * The screen as drawn shows avatar 1 once, as the view `tag` where it lays out: inside its rect
 * a filled circle, and no avatar-1 orange anywhere else (avatars 6 and 11, the same color, are
 * left out by their rects).
 */
async function expectOneAvatar(tag: number): Promise<void> {
  const image = await app.screenshot();
  const [avatar] = (await app.queryAll("avatar-1")).filter((n) => n.tag === tag);
  expect(avatar?.rect).toBeTruthy();
  const [x, y, width, height] = app.toPixels(avatar!.rect!);
  const inside = image.crop(x, y, width, height).count(ORANGE);
  // A circle fills π/4 of its square; edges are antialiased.
  expect(inside).toBeGreaterThan(0.7 * (Math.PI / 4) * width * height);
  const others = [...(await app.queryAll("avatar-6")), ...(await app.queryAll("avatar-11"))];
  for (const rect of [avatar!.rect!, ...others.flatMap((n) => (n.rect ? [n.rect] : []))]) blank(image, app.toPixels(rect));
  expect(image.boundsOf(ORANGE)).toBeNull();
}

/** Paints a pixel rect (and a 2 px margin, for antialiasing) black. */
function blank(image: Image, [x, y, width, height]: [number, number, number, number]): void {
  for (let row = Math.max(0, Math.floor(y) - 2); row < Math.min(image.height, Math.ceil(y + height) + 2); row++) {
    for (let col = Math.max(0, Math.floor(x) - 2); col < Math.min(image.width, Math.ceil(x + width) + 2); col++) {
      image.set(col, row, [0, 0, 0, 255]);
    }
  }
}

test("on screen, avatar 1 shows once, where it lays out, after the push and after the pop", async () => {
  await expectOneAvatar(inbox);
  await app.tap("open-message-1");
  await expectOneAvatar(await messageAvatar());
  await app.back();
  await expectOneAvatar(inbox);
});

test("the inbox's row looks the same after a round trip as before it", async () => {
  expectImage(await app.snapshot("message-row-1"), "stack/inbox-row-1");
  await app.tap("open-message-1");
  await app.back();
  expectImage(await app.snapshot("message-row-1"), "stack/inbox-row-1");
});
