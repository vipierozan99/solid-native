import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@solid-native/renderer";
import { FakeFabric, SoundManager } from "@solid-native/renderer/testing";
import { Pressable, Text } from "@solid-native/core";

const ROOT = 21;
const LAYOUT = { x: 0, y: 0, width: 100, height: 40, pageX: 0, pageY: 0 };
const INSIDE = { pageX: 50, pageY: 20 };
const FAR_OUTSIDE = { pageX: 500, pageY: 500 };
let fabric: FakeFabric;
let dispose: (() => void) | undefined;
let log: string[];

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  log = [];
  SoundManager.touchSounds = 0;
});

afterEach(() => {
  if (fabric.root(ROOT)?.length) fabric.touch(fabric.root(ROOT)![0]!, "Cancel");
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
const touch = (testID: string, phase: "Start" | "Move" | "End" | "Cancel", point = INSIDE) =>
  fabric.touch(node(testID), phase, point);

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

  it("doesn't press when native cancels the touch", async () => {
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

    touch("inner", "Start");
    touch("inner", "End");
    await vi.advanceTimersByTimeAsync(130);
    expect(log).toEqual(["inner:pressIn", "inner:press", "inner:pressOut"]);
  });

  it("stops calling handlers once unmounted mid-press", async () => {
    await mount(() => <Pressable testID="btn" {...logged("btn")} />);

    touch("btn", "Start");
    dispose!();
    dispose = undefined;
    await vi.advanceTimersByTimeAsync(1000);
    expect(log).toEqual(["btn:pressIn"]);
  });
});
