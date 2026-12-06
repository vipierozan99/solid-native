import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { App, Trace } from "./driver/app";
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
