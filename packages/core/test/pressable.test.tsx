import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, SoundManager } from "@vipierozan99/solid-native-renderer/testing";
import { Pressable, Text } from "@vipierozan99/solid-native-core";
import { FakeGestureHandler, State, TouchEventType } from "@vipierozan99/solid-native-gestures/testing";

const ROOT = 21;
const LAYOUT = { x: 0, y: 0, width: 100, height: 40, pageX: 0, pageY: 0 };
const INSIDE = { pageX: 50, pageY: 20 };
const FAR_OUTSIDE = { pageX: 500, pageY: 500 };
let fabric: FakeFabric;
let dispose: (() => void) | undefined;
let log: string[];
let gh: FakeGestureHandler;

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
  log = [];
  SoundManager.touchSounds = 0;
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await vi.advanceTimersByTimeAsync(0);
  for (const node of fabric.findAll(ROOT, (n) => n.props.testID != null)) fabric.setLayout(node, LAYOUT);
}

const node = (testID: string) => fabric.findByTestID(ROOT, testID);
/**
 * What RNGH sends a pressable's tap when a finger goes down on it, moves, lifts (the tap
 * recognizes) or is taken by another gesture. The view is at 0,0, so view and page coordinates
 * match.
 */
function touch(testID: string, phase: "Start" | "Move" | "End" | "Cancel", point = INSIDE): void {
  const [tag] = gh.tagsOn(node(testID));
  const data = { x: point.pageX, y: point.pageY, absoluteX: point.pageX, absoluteY: point.pageY };
  if (phase === "Start") gh.setState(tag!, State.BEGAN, data);
  else if (phase === "Move") gh.touches(tag!, TouchEventType.TOUCHES_MOVE, [data]);
  else if (phase === "End") {
    gh.setState(tag!, State.ACTIVE, data);
    gh.setState(tag!, State.END, data);
  } else gh.setState(tag!, State.CANCELLED, data);
}

/** Handlers that log `<name>:<event>`. */
function logged(name: string) {
  return {
    onPress: () => log.push(`${name}:press`),
    onPressIn: () => log.push(`${name}:pressIn`),
    onPressOut: () => log.push(`${name}:pressOut`),
    onLongPress: () => log.push(`${name}:longPress`),
  };
}

describe("Pressable", () => {
  it("fires press in, press out and press on a tap, with the Android touch sound", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "End");
    // Press out waits out the minimum press duration so the pressed state is visible.
    expect(log).toEqual(["btn:pressIn", "btn:press"]);
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["btn:pressIn", "btn:press", "btn:pressOut"]);
    expect(SoundManager.touchSounds).toBe(1);
  });

  it("tells screen readers it's disabled, as RN's does, keeping its own accessibilityState", async () => {
    const [disabled, setDisabled] = createSignal<boolean | undefined>(true);
    await mount(() => (
      <Pressable testID="p" disabled={disabled()} accessibilityState={{ selected: true }} onPress={() => {}}>
        <Text>Save</Text>
      </Pressable>
    ));
    expect(fabric.findByTestID(ROOT, "p").props.accessibilityState).toEqual({ selected: true, disabled: true });
    setDisabled(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(fabric.findByTestID(ROOT, "p").props.accessibilityState).toEqual({ selected: true });
  });

  it("renders the pressed state through style and function children", async () => {
    await mount(() => (
      <Pressable testID="btn" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
        {(state) => <Text testID="label">{state.pressed ? "Pressed" : "Idle"}</Text>}
      </Pressable>
    ));
    const label = () => String(node("label").children[0]!.props.text);
    expect(node("btn").props.opacity).toBe(1);
    expect(label()).toBe("Idle");

    touch("btn", "Start");
    expect(node("btn").props.opacity).toBe(0.5);
    expect(label()).toBe("Pressed");

    touch("btn", "End");
    await vi.advanceTimersByTimeAsync(130);
    expect(node("btn").props.opacity).toBe(1);
    expect(label()).toBe("Idle");
  });

  it("fires long press instead of press when held", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(500);
    touch("btn", "End");
    expect(log).toEqual(["btn:pressIn", "btn:longPress", "btn:pressOut"]);
  });

  it("cancels the press when the touch leaves the press rect, and resumes when it returns", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "Move", FAR_OUTSIDE);
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["btn:pressIn", "btn:pressOut"]);

    // Within the default press retention offset (20px) of the bounds.
    touch("btn", "Move", { pageX: 110, pageY: 20 });
    touch("btn", "End", { pageX: 110, pageY: 20 });
    expect(log).toEqual(["btn:pressIn", "btn:pressOut", "btn:pressIn", "btn:press"]);
  });

  it("releasing outside the press rect doesn't press", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "Move", FAR_OUTSIDE);
    touch("btn", "End", FAR_OUTSIDE);
    await vi.advanceTimersByTimeAsync(500);
    expect(log).toEqual(["btn:pressIn", "btn:pressOut"]);
  });

  it("ignores touches while disabled, reading the prop at touch time", async () => {
    const [disabled, setDisabled] = createSignal(true);
    await mount(() => <Pressable testID="btn" disabled={disabled()} {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "End");
    expect(log).toEqual([]);

    setDisabled(false);
    await vi.advanceTimersByTimeAsync(0);
    touch("btn", "Start");
    touch("btn", "End");
    expect(log).toEqual(["btn:pressIn", "btn:press"]);
  });

  it("is a tap that never fails on its own, so other gestures decide", async () => {
    await mount(() => <Pressable testID="btn" hitSlop={8} {...logged("btn")} />);
    const [tag] = gh.tagsOn(node("btn"));
    expect(gh.handler(tag!).config).toMatchObject({ maxDurationMs: 2147483647, shouldCancelWhenOutside: false, needsPointerData: true, hitSlop: 8 });
  });

  it("doesn't press when another gesture takes the touch", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "Cancel");
    await vi.advanceTimersByTimeAsync(500);
    expect(log).toEqual(["btn:pressIn", "btn:pressOut"]);
  });

  it("presses only the innermost of nested pressables", async () => {
    await mount(() => (
      <Pressable testID="outer" {...logged("outer")}>
        <Pressable testID="inner" {...logged("inner")} />
      </Pressable>
    ));

    // Both taps begin; the inner one recognizes, which cancels the outer one.
    touch("inner", "Start");
    touch("outer", "Start");
    touch("inner", "End");
    touch("outer", "Cancel");
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["inner:pressIn", "inner:press", "inner:pressOut"]);

    // In the other order, the outer one lets go when the inner one begins (its press out
    // waits out the minimum pressed duration).
    log.length = 0;
    touch("outer", "Start");
    touch("inner", "Start");
    touch("inner", "End");
    touch("outer", "Cancel");
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["outer:pressIn", "inner:pressIn", "inner:press", "outer:pressOut", "inner:pressOut"]);

    // The next touch on the outer one alone presses it.
    log.length = 0;
    touch("outer", "Start");
    touch("outer", "End");
    expect(log).toEqual(["outer:pressIn", "outer:press"]);
  });

  it("drops a quick tap's pending press out when the next press begins, as RN's Pressability does", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    touch("btn", "End");
    await vi.advanceTimersByTimeAsync(50);
    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(200);
    // Still held: no press out from the first tap in the middle of it.
    expect(log).toEqual(["btn:pressIn", "btn:press", "btn:pressIn"]);
    touch("btn", "End");
    expect(log).toEqual(["btn:pressIn", "btn:press", "btn:pressIn", "btn:press", "btn:pressOut"]);
  });

  it("releases a disabled outer pressable when the inner one presses", async () => {
    const [disabled, setDisabled] = createSignal(true);
    await mount(() => (
      <Pressable testID="outer" disabled={disabled()} {...logged("outer")}>
        <Pressable testID="inner" {...logged("inner")} />
      </Pressable>
    ));

    // The outer tap is disabled, so it never begins or ends.
    touch("inner", "Start");
    touch("inner", "End");
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["inner:pressIn", "inner:press", "inner:pressOut"]);

    log.length = 0;
    setDisabled(false);
    await vi.advanceTimersByTimeAsync(0);
    touch("outer", "Start");
    touch("outer", "End");
    expect(log).toEqual(["outer:pressIn", "outer:press"]);
  });

  it("stops calling handlers once unmounted mid-press", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    dispose!();
    dispose = undefined;
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(["btn:pressIn"]);
  });

  it("is focusable by default, as RN's, and reports focus and blur", async () => {
    await mount(() => (
      <>
        <Pressable testID="btn" onFocus={() => log.push("focus")} onBlur={() => log.push("blur")} />
        <Pressable testID="off" focusable={false} />
      </>
    ));
    // Native makes a focusable view clickable, for Enter and the D-pad.
    expect(node("btn").props.focusable).toBe(true);
    expect(node("off").props.focusable).toBe(false);
    fabric.dispatchEvent(node("btn"), "topFocus");
    fabric.dispatchEvent(node("btn"), "topBlur");
    expect(log).toEqual(["focus", "blur"]);
  });

  it("presses on a click that isn't a touch (Enter or the D-pad on the focused view), unless disabled", async () => {
    const [disabled, setDisabled] = createSignal(false);
    await mount(() => <Pressable testID="btn" disabled={disabled()} onPress={() => log.push("press")} />);
    fabric.dispatchEvent(node("btn"), "topClick", {});
    expect(log).toEqual(["press"]);
    // A click from a pointer is the tap's, which presses already.
    fabric.dispatchEvent(node("btn"), "topClick", { pointerType: "touch" });
    expect(log).toEqual(["press"]);
    setDisabled(true);
    await vi.advanceTimersByTimeAsync(0);
    fabric.dispatchEvent(node("btn"), "topClick", {});
    expect(log).toEqual(["press"]);
  });
});
