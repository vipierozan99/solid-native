import { createRoot, createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { View } from "@solid-native/core";
import { createUIMemo, createUIValue, getBridge, setUIBridge, type UIBridge } from "../src/core";
import { installTestUIThread, type TestUIThread } from "../src/testing";

const ROOT = 17;
let fabric: FakeFabric;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUIThread();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

/** Resolves once a timer runs: an endless chain of microtasks would never let it. */
const timer = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("delivery to the UI thread", () => {
  it("doesn't loop on a view with a UI value mounted and removed in the same task", async () => {
    const [shown, setShown] = createSignal(false);
    const x = createUIValue(1);
    dispose = render(() => <View><Show when={shown()}><View testID="flash" style={{ opacity: x }} /></Show></View>, ROOT);
    await nextCommit();
    const commits = fabric.calls.completeRoot;
    fabric.runTask(() => {
      setShown(true);
      flush();
      setShown(false);
      flush();
    });
    await timer();
    // At most the task's own commit, not one after another.
    expect(fabric.calls.completeRoot - commits).toBeLessThanOrEqual(1);
    expect(ui.applied.flatMap((batch) => batch.updates).some((update) => "opacity" in update.props)).toBe(false);
  });

  it("doesn't loop after a render that threw below a view with a UI value", async () => {
    const x = createUIValue(1);
    const Throws = (): never => {
      throw new Error("boom");
    };
    expect(() => render(() => <View style={{ opacity: x }}><Throws /></View>, ROOT)).toThrow("boom");
    await timer();
  });

  it("still binds a view that's committed later than the task that made it", async () => {
    const [shown, setShown] = createSignal(false);
    const x = createUIValue(0.5);
    dispose = render(() => <View>{shown() ? <View testID="late" style={{ opacity: x }} /> : null}</View>, ROOT);
    await nextCommit();
    fabric.runTask(() => {
      setShown(true);
      flush();
    });
    await nextCommit();
    await timer();
    const late = fabric.findByTestID(ROOT, "late");
    x.set(0.25);
    await nextCommit();
    await timer();
    const last = ui.applied.flatMap((batch) => batch.updates).filter((update) => update.tag === late.tag && "opacity" in update.props).at(-1);
    expect(last?.props.opacity).toBe(0.25);
  });
});

describe("worklet check", () => {
  it("throws in dev for a plain function where a worklet must go, when the bridge can tell", () => {
    const test = getBridge();
    setUIBridge({ ...test, isWorklet: (fn: unknown) => typeof fn === "function" && "__workletHash" in fn } as UIBridge);
    try {
      expect(() => createRoot(() => createUIMemo(() => 1))).toThrow(/createUIMemo takes a worklet/);
      const worklet = Object.assign(() => 1, { __workletHash: 1 });
      expect(() => createRoot(() => createUIMemo(worklet))).not.toThrow();
    } finally {
      setUIBridge(test);
    }
  });
});
