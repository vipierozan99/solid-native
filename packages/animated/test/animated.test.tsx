import { createSignal, flush, For, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { View } from "@solid-native/core";
import { createUIMemo, createUIValue, toUI, type UIValue } from "../src/core";
import { installTestUIThread, type TestUIThread } from "../src/testing";

const ROOT = 11;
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

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

/** Lets the graph's microtask flush run. */
const frame = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("UI values in style", () => {
  it("keeps them out of the JS commit and binds them right after it", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(10);
      const opacity = createUIMemo(() => {
        "worklet";
        return x() / 100;
      });
      return <View testID="box" style={{ width: 50, opacity, transform: [{ translateX: x }, { scale: 2 }] }} />;
    });

    const box = fabric.findByTestID(ROOT, "box");
    // Never flattened: the UI thread writes to its native view.
    expect(box.props).toEqual({ testID: "box", width: 50, collapsable: false });
    expect(ui.applied).toEqual([
      {
        commit: true,
        updates: [{ tag: box.tag, props: { opacity: 0.1, transform: [{ translateX: 10 }, { scale: 2 }] }, layout: false }],
      },
    ]);
  });

  it("applies UI-thread changes in one batch, straight to the view unless layout changes", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      return (
        <View>
          <View testID="moving" style={{ transform: [{ translateX: x }] }} />
          <View testID="growing" style={{ height: x }} />
        </View>
      );
    });
    ui.applied.length = 0;
    fabric.resetCalls();

    ui.run(() => {
      x.set(5);
      x.set(7);
    });
    await frame();

    const moving = fabric.findByTestID(ROOT, "moving");
    const growing = fabric.findByTestID(ROOT, "growing");
    expect(ui.applied).toEqual([
      {
        commit: false,
        updates: [
          { tag: moving.tag, props: { transform: [{ translateX: 7 }] }, layout: false },
          { tag: growing.tag, props: { height: 7 }, layout: true },
        ],
      },
    ]);
    expect(fabric.calls.completeRoot).toBe(0);
  });

  it("splits a node's layout props from the rest, which always go straight to the view", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(1);
      return <View testID="box" style={{ height: x, opacity: x }} />;
    });
    const tag = fabric.findByTestID(ROOT, "box").tag;
    ui.applied.length = 0;

    ui.run(() => x.set(0.5));
    await frame();

    expect(ui.applied).toEqual([
      {
        commit: false,
        updates: [
          { tag, props: { height: 0.5 }, layout: true },
          { tag, props: { opacity: 0.5 }, layout: false },
        ],
      },
    ]);
  });

  it("tracks UI memos dynamically", async () => {
    let compact!: UIValue<boolean>, scroll!: UIValue<number>;
    let runs = 0;
    await mount(() => {
      compact = createUIValue(false);
      scroll = createUIValue(0);
      const height = createUIMemo(() => {
        "worklet";
        runs++;
        return compact() ? 56 : Math.max(56, 140 - scroll());
      });
      return <View testID="header" style={{ height }} />;
    });
    expect(ui.applied.at(-1)!.updates[0]!.props).toEqual({ height: 140 });

    ui.run(() => scroll.set(40));
    await frame();
    expect(ui.applied.at(-1)!.updates[0]!.props).toEqual({ height: 100 });

    ui.run(() => compact.set(true));
    await frame();
    expect(ui.applied.at(-1)!.updates[0]!.props).toEqual({ height: 56 });

    // While compact, the memo no longer reads scroll, so scrolling doesn't rerun it.
    const before = { runs, batches: ui.applied.length };
    ui.run(() => scroll.set(80));
    await frame();
    expect({ runs, batches: ui.applied.length }).toEqual(before);
  });
});

describe("JS to UI", () => {
  it("delivers toUI changes after the commit of the task that made them", async () => {
    const [count, setCount] = createSignal(1);
    await mount(() => {
      const width = toUI(() => count() * 10);
      return <View testID="box" style={{ width, backgroundColor: count() > 1 ? "red" : "blue" }} />;
    });
    const box = fabric.findByTestID(ROOT, "box");
    ui.applied.length = 0;
    fabric.resetCalls();

    fabric.runTask(() => {
      setCount(2);
      flush();
    });

    // One task: the JS commit (backgroundColor), then the UI value, flagged to commit after it.
    expect(fabric.calls.completeRoot).toBe(1);
    expect(fabric.findByTestID(ROOT, "box").props.backgroundColor).toBe(0xffff0000 | 0);
    expect(ui.applied).toEqual([{ commit: true, updates: [{ tag: box.tag, props: { width: 20 }, layout: true }] }]);
  });

  it("delivers a JS set even when the task changes nothing else", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      return <View testID="box" style={{ opacity: x }} />;
    });
    ui.applied.length = 0;
    fabric.resetCalls();

    fabric.runTask(() => x.set(0.5));

    expect(fabric.calls.completeRoot).toBe(0);
    expect(ui.applied).toEqual([
      { commit: true, updates: [{ tag: fabric.findByTestID(ROOT, "box").tag, props: { opacity: 0.5 }, layout: false }] },
    ]);
  });

  it("keeps a key on the UI thread once it held a UI value", async () => {
    const [animated, setAnimated] = createSignal(true);
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0.2);
      return <View testID="box" style={{ opacity: animated() ? x : 0.7 }} />;
    });
    ui.applied.length = 0;

    fabric.runTask(() => {
      setAnimated(false);
      flush();
    });

    const box = fabric.findByTestID(ROOT, "box");
    expect(box.props.opacity).toBeUndefined();
    expect(ui.applied.at(-1)!.updates).toEqual([{ tag: box.tag, props: { opacity: 0.7 }, layout: false }]);

    // No longer depends on x.
    ui.applied.length = 0;
    ui.run(() => x.set(0.9));
    await frame();
    expect(ui.applied).toEqual([]);
  });
});

describe("disposal", () => {
  it("unbinds a removed node's keys and disposes its UI values", async () => {
    const [shown, setShown] = createSignal(true);
    let x!: UIValue<number>;
    await mount(() => (
      <Show when={shown()}>
        {(() => {
          x = createUIValue(3);
          const y = createUIMemo(() => {
            "worklet";
            return x() * 2;
          });
          return <View testID="box" style={{ transform: [{ translateX: y }], opacity: 0.5 }} />;
        })()}
      </Show>
    ));
    const tag = fabric.findByTestID(ROOT, "box").tag;
    expect(ui.graph.size).toMatchObject({ values: 2, bindings: 1 });
    ui.applied.length = 0;

    fabric.runTask(() => {
      setShown(false);
      flush();
    });

    expect(ui.graph.size).toMatchObject({ values: 0, bindings: 0 });
    // Nulls make the backend's registry forget the keys.
    expect(ui.applied).toEqual([{ commit: false, updates: [{ tag, props: { transform: null }, layout: true }] }]);

    // A stale handle on the UI side no longer reaches native.
    ui.applied.length = 0;
    ui.run(() => x.set(10));
    await frame();
    expect(ui.applied).toEqual([]);
  });

  it("empties the backend's registry once more nodes were unbound than are bound, keeping live props", async () => {
    const [count, setCount] = createSignal(40);
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(1);
      const rows = () => Array.from({ length: count() }, (_, i) => i);
      return (
        <View>
          <View testID="keeper" style={{ height: x, opacity: 0.5 }} />
          <For each={rows()}>{() => <View style={{ opacity: x }} />}</For>
        </View>
      );
    });
    const keeper = fabric.findByTestID(ROOT, "keeper").tag;
    ui.run(() => x.set(2));
    await frame();
    expect(ui.collected).toEqual([]);

    // 30 unbound: not more than 32, nothing collected.
    fabric.runTask(() => {
      setCount(10);
      flush();
    });
    expect(ui.collected).toEqual([]);

    fabric.runTask(() => {
      setCount(0);
      flush();
    });
    expect(ui.graph.size.bindings).toBe(1);
    expect(ui.collected).toEqual([{ surfaces: [1], updates: [{ tag: keeper, props: { height: 2 } }] }]);
  });
});
