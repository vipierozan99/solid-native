import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, SoundManager } from "@vipierozan99/solid-native-renderer/testing";
import { Button } from "@vipierozan99/solid-native-core";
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

describe("Button", () => {
  it("is an uppercase title on a raised blue rectangle, and presses", async () => {
    await mount(() => <Button testID="btn" title="Save" onPress={() => log.push("press")} />);
    const box = node("btn").children[0]!;
    expect(box.props).toMatchObject({ elevation: 4, backgroundColor: 0xff2196f3 | 0 });
    // Uppercase on screen (textTransform), the title as written for queries and screen readers.
    expect(box.children[0]!.props).toMatchObject({ textTransform: "uppercase" });
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain('"Save"');
    expect(node("btn").props).toMatchObject({ role: "button", accessibilityState: { disabled: undefined } });
    touch("btn", "Start");
    touch("btn", "End");
    expect(log).toEqual(["press"]);
  });

  it("dims while pressed", async () => {
    await mount(() => <Button testID="btn" title="Save" />);
    touch("btn", "Start");
    await vi.advanceTimersByTimeAsync(0);
    expect(node("btn").props.opacity).toBe(0.6);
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
