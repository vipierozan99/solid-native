import { createSignal, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createComponent, createElement, insert, render, setProp, setTransitionStyle, type EnterContext, type ExitContext, type HostNode } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

// The `presenceMode` prop (docs/transitions.md, Presence): how a parent's exiting and entering
// children share it.

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A parent showing "a" or "b", each with an exit and an entering that record their contexts. */
function swap(mode: string) {
  const [which, setWhich] = createSignal("a");
  const exits: ExitContext[] = [];
  const enters: string[] = [];
  const child = (id: string) => {
    const node = createElement("RCTView");
    setProp(node, "testID", id);
    setProp(node, "style", { height: 40, marginTop: 4 });
    setProp(node, "exiting", (exit: ExitContext) => exits.push(exit));
    setProp(node, "entering", (enter: EnterContext) => void enters.push(id));
    return node;
  };
  cleanup.push(
    render(() => {
      const parent = createElement("RCTView");
      setProp(parent, "testID", "parent");
      setProp(parent, "presenceMode", mode);
      insert(parent, () =>
        createComponent(Show as never, {
          get when() {
            return which() === "a";
          },
          get fallback() {
            return child("b");
          },
          get children() {
            return child("a");
          },
        }),
      );
      return parent as never;
    }, 1),
  );
  const ids = () => fabric.findByTestID(1, "parent").children.map((c) => c.props.testID);
  return { setWhich, exits, enters, ids };
}

async function swapped(mode: string) {
  const s = swap(mode);
  await nextCommit();
  fabric.setLayout(fabric.findByTestID(1, "a"), { x: 0, y: 4, width: 300, height: 40, pageX: 0, pageY: 4 });
  s.setWhich("b");
  await nextCommit();
  await flushMicrotasks();
  await nextCommit();
  return s;
}

describe("presenceMode", () => {
  it("popLayout (default) pins the exit and mounts the new child at once", async () => {
    const { exits, enters, ids } = await swapped("popLayout");
    expect(ids()).toEqual(["b", "a"]);
    expect(fabric.findByTestID(1, "a").props).toMatchObject({ position: "absolute", top: 4 });
    expect(exits).toHaveLength(1);
    expect(enters).toEqual(["a", "b"]);
  });

  it("sync keeps the exit in the layout while the new child enters", async () => {
    const { exits, enters, ids } = await swapped("sync");
    expect(ids()).toEqual(["b", "a"]);
    const ghost = fabric.findByTestID(1, "a").props;
    expect(ghost).not.toHaveProperty("position");
    expect(ghost).toMatchObject({ marginTop: 4 });
    expect(exits).toHaveLength(1);
    expect(enters).toEqual(["a", "b"]);
  });

  it("wait holds the new child back until the exit ends, then enters it", async () => {
    const { exits, enters, ids } = await swapped("wait");
    expect(ids()).toEqual(["a"]);
    expect(fabric.findByTestID(1, "a").props).not.toHaveProperty("position");
    expect(enters).toEqual(["a"]);

    exits[0]!.done();
    await nextCommit();
    expect(ids()).toEqual(["b"]);
    expect(enters).toEqual(["a", "b"]);
  });

  it("wait holds children inserted while an exit runs", async () => {
    const { setWhich, exits, ids } = await swapped("wait");
    // Back to "a" and again to "b" while a's exit runs: the new "a" (no layout) goes at once,
    // and the newest "b" waits for the first exit.
    setWhich("a");
    await nextCommit();
    setWhich("b");
    await nextCommit();
    await flushMicrotasks();
    expect(ids()).toEqual(["a"]);
    exits[0]!.done();
    await nextCommit();
    expect(ids()).toEqual(["b"]);
  });
});

// Transition styles are layers: an entering or exiting animation's, and a shared transition's
// hiding (`setTransitionStyle`). Each writer changes only its own.
describe("transition styles", () => {
  function mountOne(handlers: { entering?: (enter: EnterContext) => void; exiting?: (exit: ExitContext) => void }) {
    const [shown, setShown] = createSignal(true);
    let node!: HostNode;
    cleanup.push(
      render(() => {
        const parent = createElement("RCTView");
        insert(parent, () =>
          createComponent(Show as never, {
            get when() {
              return shown();
            },
            get children() {
              node = createElement("RCTView");
              setProp(node, "testID", "child");
              setProp(node, "style", { height: 40, opacity: 0.8 });
              if (handlers.entering) setProp(node, "entering", handlers.entering);
              if (handlers.exiting) setProp(node, "exiting", handlers.exiting);
              return node;
            },
          }),
        );
        return parent as never;
      }, 1),
    );
    return { node: () => node, setShown, props: () => fabric.findByTestID(1, "child").props };
  }

  it("showing a hidden node again keeps its entering style", async () => {
    const m = mountOne({ entering: (enter) => enter.setStyle({ opacity: 0.5 }) });
    await nextCommit();
    expect(m.props().opacity).toBe(0.5);
    setTransitionStyle(m.node(), { opacity: 0 });
    await nextCommit();
    expect(m.props().opacity).toBe(0);
    setTransitionStyle(m.node(), null);
    await nextCommit();
    expect(m.props().opacity).toBe(0.5);
  });

  it("an exit's style doesn't show a hidden node", async () => {
    let exit!: ExitContext;
    const m = mountOne({ exiting: (e) => (exit = e) });
    await nextCommit();
    fabric.setLayout(fabric.findByTestID(1, "child"), { x: 0, y: 0, width: 300, height: 40, pageX: 0, pageY: 0 });
    setTransitionStyle(m.node(), { opacity: 0 });
    m.setShown(false);
    await nextCommit();
    await flushMicrotasks();
    exit.setStyle({ opacity: 0.3, transform: [{ translateX: 10 }] });
    await nextCommit();
    expect(m.props().opacity).toBe(0);
    expect(m.props().transform).toEqual([{ translateX: 10 }]);
    exit.done();
  });
});
