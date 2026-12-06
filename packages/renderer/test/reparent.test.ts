import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createComponent, createElement, insert, render, setProp } from "../src";
import { commit } from "../src/host";
import { FakeFabric, nextCommit } from "../src/testing";

// A node Solid moves to another parent keeps its tag: Fabric's mutations for it are fixed up
// natively (cpp/MountRewrites.h, `keepMovedViews`) to move its view. Moving one to another surface is refused.

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

function view(testID: string) {
  const node = createElement("RCTView");
  setProp(node, "testID", testID);
  return node;
}

describe("moving a node to another parent", () => {
  it("keeps its tag", async () => {
    const [left, setLeft] = createSignal(true);
    const box = view("box");
    cleanup.push(
      render(() => {
        const root = view("root");
        const a = view("a");
        const b = view("b");
        insert(root, a);
        insert(root, b);
        insert(a, () => createComponent(Show as never, { get when() { return left(); }, children: box }));
        insert(b, () => createComponent(Show as never, { get when() { return !left(); }, children: box }));
        return root as never;
      }, 1),
    );
    await nextCommit();
    const tag = fabric.findByTestID(1, "box").tag;
    expect(fabric.findByTestID(1, "a").children.map((c) => c.tag)).toEqual([tag]);

    setLeft(false);
    await nextCommit();
    expect(fabric.findByTestID(1, "a").children).toEqual([]);
    expect(fabric.findByTestID(1, "b").children.map((c) => c.tag)).toEqual([tag]);
  });

  it("refuses a move to another surface", async () => {
    const [first, setFirst] = createSignal(true);
    const box = view("box");
    const surface = (rootTag: number, when: () => boolean) =>
      render(() => {
        const root = view(`root${rootTag}`);
        insert(root, () => createComponent(Show as never, { get when() { return when(); }, children: box }));
        return root as never;
      }, rootTag);
    cleanup.push(surface(1, first), surface(2, () => !first()));
    await nextCommit();
    expect(fabric.findByTestID(1, "box").tag).toBe(box.tag);

    setFirst(false);
    flush();
    expect(() => commit()).toThrow(/moved from surface 1 to surface 2/);
    // Move it back before the scheduled commit runs into it again.
    setFirst(true);
    flush();
    await nextCommit();
    expect(fabric.findByTestID(1, "box").tag).toBe(box.tag);
  });
});
