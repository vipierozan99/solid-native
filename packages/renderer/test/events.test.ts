import { createSignal, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createComponent, createElement, insert, render, setProp, type ExitContext } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

// A node Solid has removed gets no events, as React's unmounted host views don't: native may
// still have its view (a popped screen's, kept for the exit; an exiting ghost), but its owner,
// and so its handlers' world, is disposed.

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function mount(exiting?: (exit: ExitContext) => void) {
  const [shown, setShown] = createSignal(true);
  const calls: string[] = [];
  cleanup.push(
    render(() => {
      const parent = createElement("RCTView");
      setProp(parent, "testID", "parent");
      insert(parent, () =>
        createComponent(Show as never, {
          get when() {
            return shown();
          },
          get children() {
            const box = createElement("RCTView");
            setProp(box, "testID", "box");
            setProp(box, "onLayout", () => calls.push("box"));
            if (exiting) setProp(box, "exiting", exiting);
            const inner = createElement("RCTView");
            setProp(inner, "testID", "inner");
            setProp(inner, "onLayout", () => calls.push("inner"));
            insert(box, inner);
            return box;
          },
        }),
      );
      return parent as never;
    }, 1),
  );
  return { setShown, calls };
}

describe("events after removal", () => {
  it("delivers to a node in the tree", async () => {
    const { calls } = mount();
    await nextCommit();
    fabric.dispatchEvent(fabric.findByTestID(1, "box"), "topLayout", { layout: {} });
    expect(calls).toEqual(["box"]);
  });

  it("drops events for a node Solid removed, though native still has its view", async () => {
    const { setShown, calls } = mount();
    await nextCommit();
    const box = fabric.findByTestID(1, "box");
    const inner = fabric.findByTestID(1, "inner");
    setShown(false);
    await nextCommit();
    fabric.dispatchEvent(box, "topLayout", { layout: {} });
    fabric.dispatchEvent(inner, "topLayout", { layout: {} });
    expect(calls).toEqual([]);
  });

  it("drops events for an exiting ghost and what's in it", async () => {
    let exit: ExitContext | undefined;
    const { setShown, calls } = mount((e) => (exit = e));
    await nextCommit();
    fabric.setLayout(fabric.findByTestID(1, "box"), { x: 0, y: 0, width: 100, height: 40, pageX: 0, pageY: 0 });
    setShown(false);
    await nextCommit();
    await flushMicrotasks();
    expect(exit).toBeDefined();
    fabric.dispatchEvent(fabric.findByTestID(1, "box"), "topLayout", { layout: {} });
    fabric.dispatchEvent(fabric.findByTestID(1, "inner"), "topLayout", { layout: {} });
    expect(calls).toEqual([]);
    exit!.done();
  });
});
