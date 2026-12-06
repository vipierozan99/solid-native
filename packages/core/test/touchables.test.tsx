import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@solid-native/renderer";
import { FakeFabric, SoundManager } from "@solid-native/renderer/testing";
import { Button, TouchableHighlight, TouchableOpacity, TouchableWithoutFeedback, Text, View } from "@solid-native/core";
import { FakeGestureHandler, State, TouchEventType } from "@solid-native/gestures/testing";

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

const opacity = (testID: string) => node(testID).props.opacity;

describe("TouchableOpacity", () => {
  it("dims at once on press in and fades back on press out", async () => {
    await mount(() => <TouchableOpacity testID="btn" style={{ opacity: 0.9 }} {...logged("btn")} />);
    expect(opacity("btn")).toBe(0.9);
    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(0);
    expect(opacity("btn")).toBe(0.2);
    touch("btn", "End");
    await vi.advanceTimersByTimeAsync(130 + 16 * 4);
    const mid = opacity("btn") as number;
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.9);
    await vi.advanceTimersByTimeAsync(400);
    expect(opacity("btn")).toBe(0.9);
    expect(log).toEqual(["btn:pressIn", "btn:press", "btn:pressOut"]);
  });

  it("takes activeOpacity", async () => {
    await mount(() => <TouchableOpacity testID="btn" activeOpacity={0.5} />);
    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(0);
    expect(opacity("btn")).toBe(0.5);
  });
});

describe("TouchableHighlight", () => {
  it("shows the underlay and dims its child while pressed", async () => {
    const underlay: string[] = [];
    await mount(() => (
      <TouchableHighlight
        testID="btn"
        underlayColor="red"
        onShowUnderlay={() => underlay.push("show")}
        onHideUnderlay={() => underlay.push("hide")}
        {...logged("btn")}
      >
        <View testID="child" />
      </TouchableHighlight>
    ));
    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(0);
    expect(node("btn").props.backgroundColor).toBe(0xffff0000 | 0);
    expect(opacity("child")).toBe(0.85);
    touch("btn", "End");
    await vi.advanceTimersByTimeAsync(200);
    expect(node("btn").props.backgroundColor ?? null).toBeNull();
    expect(opacity("child") ?? null).toBeNull();
    expect(underlay).toEqual(["show", "hide"]);
    expect(log).toEqual(["btn:pressIn", "btn:press", "btn:pressOut"]);
  });

  it("needs one native child", async () => {
    expect(() => render(() => <TouchableHighlight><Text>a</Text><Text>b</Text></TouchableHighlight>, ROOT)).toThrow(/exactly one child/);
  });
});

describe("TouchableWithoutFeedback", () => {
  it("presses on its child, with no view of its own, and gives it its props", async () => {
    await mount(() => (
      <View testID="parent">
        <TouchableWithoutFeedback accessibilityLabel="Tap" {...logged("twf")}>
          <View testID="child" />
        </TouchableWithoutFeedback>
      </View>
    ));
    expect(node("parent").children.map((c) => c.props.testID)).toEqual(["child"]);
    expect(node("child").props).toMatchObject({ accessibilityLabel: "Tap", focusable: true, accessible: true });
    touch("child", "Start");
    touch("child", "End");
    await vi.advanceTimersByTimeAsync(200);
    expect(log).toEqual(["twf:pressIn", "twf:press", "twf:pressOut"]);
  });

  it("passes testID to the child", async () => {
    await mount(() => (
      <TouchableWithoutFeedback testID="outer" onPress={() => log.push("press")}>
        <View />
      </TouchableWithoutFeedback>
    ));
    touch("outer", "Start");
    touch("outer", "End");
    expect(log).toEqual(["press"]);
  });
});

describe("Button", () => {
  it("is an uppercase title on a raised blue rectangle, and presses", async () => {
    await mount(() => <Button testID="btn" title="Save" onPress={() => log.push("press")} />);
    const box = node("btn").children[0]!;
    expect(box.props).toMatchObject({ elevation: 4, backgroundColor: 0xff2196f3 | 0 });
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain("SAVE");
    expect(node("btn").props).toMatchObject({ role: "button", accessibilityState: { disabled: undefined } });
    touch("btn", "Start");
    touch("btn", "End");
    expect(log).toEqual(["press"]);
  });

  it("is gray and doesn't press when disabled", async () => {
    await mount(() => <Button testID="btn" title="Save" disabled onPress={() => log.push("press")} />);
    expect(node("btn").children[0]!.props.backgroundColor).toBe(0xffdfdfdf | 0);
    expect(node("btn").props.accessibilityState).toEqual({ disabled: true });
    touch("btn", "Start");
    touch("btn", "End");
    expect(log).toEqual([]);
  });
});
