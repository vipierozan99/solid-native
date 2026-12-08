import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, insert, observeCommits, render, setFrozen, setProp, type CommitStats, type HostNode } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

let fabric: FakeFabric;
let cleanup: (() => void)[] = [];

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});

const label = (testID: string) => fabric.findByTestID(1, testID).props.accessibilityLabel;

describe("setFrozen", () => {
  it("keeps a frozen subtree's changes off native, commits the rest, and sends them when unfrozen", async () => {
    const stats: CommitStats[] = [];
    cleanup.push(observeCommits((s) => stats.push(s)));
    const [text, setText] = createSignal("a");
    const [children, setChildren] = createSignal(["x"]);
    let screen!: HostNode;
    cleanup.push(
      render(() => {
        const root = createElement("RCTView");
        screen = createElement("RCTView");
        const deep = createElement("RCTView");
        const visible = createElement("RCTView");
        setProp(screen, "testID", "screen");
        setProp(deep, "testID", "deep");
        setProp(visible, "testID", "visible");
        insert(root, screen);
        insert(root, visible);
        insert(screen, deep);
        insert(deep, () => (setProp(deep, "accessibilityLabel", text()), undefined));
        insert(visible, () => (setProp(visible, "accessibilityLabel", text()), undefined));
        insert(screen, () =>
          children().map((id) => {
            const child = createElement("RCTView");
            setProp(child, "testID", id);
            return child;
          }),
        );
        return root as never;
      }, 1),
    );
    await nextCommit();
    expect(label("deep")).toBe("a");

    setFrozen(screen, true);
    // A change only inside the frozen screen doesn't commit at all.
    const commits = stats.length;
    setChildren(["x", "y"]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stats.length).toBe(commits);

    setText("b");
    setChildren(["x", "y", "z"]);
    await nextCommit();
    // The visible view updated; the frozen screen didn't, nor did the commit clone into it.
    expect(label("visible")).toBe("b");
    expect(label("deep")).toBe("a");
    expect(fabric.findAll(1, (n) => n.props.testID === "y")).toEqual([]);
    expect(stats.at(-1)!.cloned).toBe(2); // visible and the root

    setFrozen(screen, false);
    await nextCommit();
    expect(label("deep")).toBe("b");
    expect(fabric.findAll(1, (n) => n.props.testID === "y" || n.props.testID === "z")).toHaveLength(2);
  });

  it("builds a frozen node that was never built: there's nothing native could keep", async () => {
    cleanup.push(
      render(() => {
        const view = createElement("RCTView");
        setProp(view, "testID", "new");
        setFrozen(view, true);
        return view as never;
      }, 1),
    );
    await nextCommit();
    expect(fabric.findAll(1, (n) => n.props.testID === "new")).toHaveLength(1);
  });
});
