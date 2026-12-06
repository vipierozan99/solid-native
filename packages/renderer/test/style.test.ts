import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, insert, render, setProp } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

describe("style updates", () => {
  it("sends only the keys that changed, even next to converted ones", async () => {
    const sent: Record<string, unknown>[] = [];
    const clone = fabric.cloneNodeWithNewProps.bind(fabric);
    fabric.cloneNodeWithNewProps = (node, props) => (sent.push({ ...props }), clone(node, props));
    // A big static style with keys a converter turns into new objects each time.
    const card = Object.freeze({ boxShadow: "0 2px 4px red", transform: "rotate(5deg)", backgroundColor: "white", padding: 8 });
    const [opacity, setOpacity] = createSignal(1);

    cleanup.push(
      render(() => {
        const view = createElement("RCTView");
        insert(view, () => (setProp(view, "style", [card, { opacity: opacity() }]), undefined));
        return view as never;
      }, 1),
    );
    await nextCommit();
    setOpacity(0.5);
    await nextCommit();

    expect(sent).toEqual([{ opacity: 0.5 }]);
  });
});
