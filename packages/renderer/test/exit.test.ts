import { createSignal, For } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createComponent, createElement, insert, render, setProp, type ExitContext } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

// The experimental `exiting` prop (docs/layout-spike.md): a removed node stays mounted as a
// ghost, pinned at its last frame, until its handler calls `done`.

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function list(initial: string[], exiting: (exit: ExitContext) => void) {
  const [items, setItems] = createSignal(initial);
  cleanup.push(
    render(() => {
      const parent = createElement("RCTView");
      setProp(parent, "testID", "list");
      insert(parent, () =>
        createComponent(For as never, {
          get each() {
            return items();
          },
          children: (item: string) => {
            const row = createElement("RCTView");
            setProp(row, "testID", item);
            setProp(row, "style", { height: 40, marginTop: 4 });
            setProp(row, "exiting", exiting);
            return row;
          },
        }),
      );
      return parent as never;
    }, 1),
  );
  const ids = () => fabric.findByTestID(1, "list").children.map((child) => child.props.testID);
  return { setItems, ids };
}

describe("exiting", () => {
  it("keeps a removed node, pinned at its last frame, until done", async () => {
    const exits: ExitContext[] = [];
    const { setItems, ids } = list(["a", "b", "c"], (exit) => exits.push(exit));
    await nextCommit();
    fabric.setLayout(fabric.findByTestID(1, "b"), { x: 0, y: 48, width: 300, height: 40, pageX: 0, pageY: 48 });

    setItems(["a", "c"]);
    await nextCommit();
    await flushMicrotasks();
    expect(ids()).toEqual(["a", "b", "c"]);
    const ghost = fabric.findByTestID(1, "b").props;
    expect(ghost).toMatchObject({ position: "absolute", left: 0, top: 48, width: 300, height: 40, margin: 0 });
    expect(ghost).not.toHaveProperty("marginTop");
    expect(exits).toHaveLength(1);
    expect(exits[0]!.frame).toEqual({ x: 0, y: 48, width: 300, height: 40 });

    exits[0]!.setStyle({ opacity: 0.5 });
    await nextCommit();
    expect(fabric.findByTestID(1, "b").props).toMatchObject({ opacity: 0.5, position: "absolute", top: 48 });

    exits[0]!.done();
    await nextCommit();
    expect(ids()).toEqual(["a", "c"]);
  });

  it("hides ghosts from Solid's own updates", async () => {
    const exits: ExitContext[] = [];
    const { setItems, ids } = list(["a", "b"], (exit) => exits.push(exit));
    await nextCommit();
    fabric.setLayout(fabric.findByTestID(1, "b"), { x: 0, y: 48, width: 300, height: 40, pageX: 0, pageY: 48 });

    setItems(["a"]);
    await nextCommit();
    // Clearing and refilling the list walks the parent's children: the ghost must not be among them.
    setItems([]);
    await nextCommit();
    setItems(["d", "e"]);
    await nextCommit();
    expect(ids()).toEqual(["b", "d", "e"]);

    exits[0]!.done();
    await nextCommit();
    expect(ids()).toEqual(["d", "e"]);
  });

  it("removes a node with no committed layout right away", async () => {
    const exits: ExitContext[] = [];
    const { setItems, ids } = list(["a", "b"], (exit) => exits.push(exit));
    await nextCommit();

    setItems(["a"]);
    await nextCommit();
    await flushMicrotasks();
    expect(ids()).toEqual(["a"]);
    expect(exits).toHaveLength(0);
  });
});
