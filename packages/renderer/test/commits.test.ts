import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, insert, observeCommits, registerPropHandler, render, setProp, type CommitStats } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

describe("observeCommits", () => {
  it("reports each completeRoot with the ShadowNodes it created and cloned", async () => {
    const stats: CommitStats[] = [];
    cleanup.push(observeCommits((s) => stats.push(s)));
    const [label, setLabel] = createSignal("a");

    cleanup.push(
      render(() => {
        const outer = createElement("RCTView");
        const inner = createElement("RCTView");
        insert(outer, inner);
        setProp(outer, "testID", "outer");
        // A reactive prop, so a signal write clones inner and the path above it.
        insert(inner, () => (setProp(inner, "testID", label()), undefined));
        return outer as never;
      }, 1),
    );
    await nextCommit();
    setLabel("b");
    await nextCommit();

    const calls = fabric.calls;
    expect(stats.map(({ rootTag, created, cloned }) => ({ rootTag, created, cloned }))).toEqual([
      { rootTag: 1, created: 2, cloned: 0 },
      { rootTag: 1, created: 0, cloned: 2 },
    ]);
    expect(calls.completeRoot).toBe(2);
    expect(calls.createNode).toBe(2);
    expect(calls.cloneNodeWithNewChildren + calls.cloneNodeWithNewProps + calls.cloneNodeWithNewChildrenAndProps).toBe(2);
    for (const s of stats) {
      expect(s.built).toBeGreaterThanOrEqual(s.start);
      expect(s.end).toBeGreaterThanOrEqual(s.built);
    }
  });

  it("stops reporting once removed", async () => {
    const stats: CommitStats[] = [];
    observeCommits((s) => stats.push(s))();
    cleanup.push(render(() => createElement("RCTView") as never, 1));
    await nextCommit();
    expect(stats).toEqual([]);
  });
});

describe("children", () => {
  it("appends reordered children one by one, so Yoga lays them out again", async () => {
    // Yoga takes a same-length child list as clean when the styles match index by index.
    const [order, setOrder] = createSignal(["a", "b"]);
    const rows = new Map(["a", "b"].map((id) => {
      const row = createElement("RCTView");
      setProp(row, "testID", id);
      return [id, row] as const;
    }));
    cleanup.push(
      render(() => {
        const list = createElement("RCTView");
        setProp(list, "testID", "list");
        insert(list, () => order().map((id) => rows.get(id)!));
        return list as never;
      }, 11),
    );
    await nextCommit();
    fabric.resetCalls();
    setOrder(["b", "a"]);
    await nextCommit();
    expect(fabric.findByTestID(11, "list").children.map((c) => c.props.testID)).toEqual(["b", "a"]);
    expect(fabric.calls.appendChild).toBe(2);
  });
});

describe("registerPropHandler", () => {
  it("takes over the prop on nodes made before it was registered", async () => {
    // Metro's inline requires can load the package that handles a prop after it was first set.
    cleanup.push(
      render(() => {
        const box = createElement("RCTView");
        setProp(box, "testID", "box");
        setProp(box, "lateProp", "x");
        return box as never;
      }, 11),
    );
    await nextCommit();
    expect(fabric.findByTestID(11, "box").props.lateProp).toBe("x");
    const seen: unknown[] = [];
    registerPropHandler("lateProp", (_node, value) => seen.push(value));
    await nextCommit();
    expect(seen).toEqual(["x"]);
    expect(fabric.findByTestID(11, "box").props.lateProp).toBeUndefined();
  });
});
