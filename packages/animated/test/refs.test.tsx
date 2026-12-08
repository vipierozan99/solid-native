import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { ScrollView, View } from "@vipierozan99/solid-native-core";
import { createScrollOffset, createUIMemo, createUIRef, createUIValue, toJS, type UIRef, type UIValue } from "../src/core";
import { dispatchCommand, measure, scrollTo } from "../src/refs";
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

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const rect = { x: 1, y: 2, width: 30, height: 40, pageX: 11, pageY: 22 };

function lastApplied(key: string): unknown {
  for (let i = ui.applied.length - 1; i >= 0; i--) {
    for (const update of ui.applied[i]!.updates) if (key in update.props) return update.props[key];
  }
  return undefined;
}

describe("UI refs", () => {
  it("measures the ref's node from a worklet, and reads null before it mounts and after it goes", async () => {
    const [shown, setShown] = createSignal(true);
    let ref!: UIRef;
    let mounted!: () => boolean | undefined;
    await mount(() => {
      ref = createUIRef();
      mounted = toJS(createUIMemo(() => measure(ref) !== null));
      return <Show when={shown()}>{<View testID="box" ref={ref} />}</Show>;
    });
    const box = fabric.findByTestID(ROOT, "box");
    expect(ref.node?.tag).toBe(box.tag);
    ui.layouts.set(box.tag, rect);
    let seen: unknown;
    ui.run(() => (seen = measure(ref)));
    expect(seen).toEqual(rect);
    await tick();
    expect(mounted()).toBe(true);

    fabric.runTask(() => {
      setShown(false);
      flush();
    });
    ui.run(() => (seen = measure(ref)));
    expect(seen).toBeNull();
    await tick();
    expect(mounted()).toBe(false);
    expect(ref.node).toBeNull();
  });

  it("scrolls the ref's scroll view and sends commands from the UI thread", async () => {
    let ref!: UIRef;
    await mount(() => {
      ref = createUIRef();
      return (
        <ScrollView testID="list" ref={ref}>
          <View style={{ height: 2000 }} />
        </ScrollView>
      );
    });
    const list = fabric.findByTestID(ROOT, "list").tag;
    ui.run(() => {
      scrollTo(ref, 0, 300, true);
      dispatchCommand(ref, "flashScrollIndicators");
    });
    expect(ui.commands).toEqual([
      [list, "scrollTo", [0, 300, true]],
      [list, "flashScrollIndicators", []],
    ]);
    // Nothing went through JS's commands.
    expect(fabric.commands).toEqual([]);
  });

  it("follows a scroll view's offset, beside its own onScrollUI", async () => {
    let ref!: UIRef;
    let own!: UIValue<number>;
    let y!: () => number;
    let x!: () => number;
    await mount(() => {
      ref = createUIRef();
      own = createUIValue(0);
      y = createScrollOffset(ref);
      x = createScrollOffset(ref, { horizontal: true });
      return (
        <View>
          <ScrollView testID="list" ref={ref} onScrollUI={(e: { contentOffset: { y: number } }) => own.set(-e.contentOffset.y)}>
            <View style={{ height: 2000 }} />
          </ScrollView>
          <View style={{ opacity: y, top: x, left: own }} />
        </View>
      );
    });
    const list = fabric.findByTestID(ROOT, "list").tag;
    // One native listener for the type, and no JS onScroll: JS doesn't wake.
    expect(ui.listening.filter(([op, tag]) => op === "listen" && tag === list).map(([, , type, consume]) => [type, consume]))
      .toEqual([["topScroll", true]]);
    ui.emit(list, "topScroll", { contentOffset: { x: 5, y: 120 } });
    await tick();
    expect(lastApplied("opacity")).toBe(120);
    expect(lastApplied("top")).toBe(5);
    expect(lastApplied("left")).toBe(-120);
  });

  it("moves its listeners with the ref to another node, and stops with its owner", async () => {
    const [which, setWhich] = createSignal<"a" | "b">("a");
    let ref!: UIRef;
    await mount(() => {
      ref = createUIRef();
      const y = createScrollOffset(ref);
      return (
        <View>
          <Show when={which() === "a"} fallback={<ScrollView testID="b" ref={ref} />}>
            <ScrollView testID="a" ref={ref} />
          </Show>
          <View style={{ opacity: y }} />
        </View>
      );
    });
    const a = fabric.findByTestID(ROOT, "a").tag;
    expect(ui.listening).toContainEqual(["listen", a, "topScroll", true]);
    fabric.runTask(() => {
      setWhich("b");
      flush();
    });
    const b = fabric.findByTestID(ROOT, "b").tag;
    expect(ui.listening).toContainEqual(["unlisten", a, "topScroll"]);
    expect(ui.listening).toContainEqual(["listen", b, "topScroll", true]);
    ui.emit(b, "topScroll", { contentOffset: { x: 0, y: 7 } });
    await tick();
    expect(lastApplied("opacity")).toBe(7);

    fabric.runTask(() => {
      dispose!();
      dispose = undefined;
    });
    await nextCommit();
    expect(ui.graph.size.listening).toBe(0);
  });
});

describe("UI values in props", () => {
  it("drives a non-style prop from the UI thread and keeps it out of the JS commit", async () => {
    let offset!: UIValue<number>;
    await mount(() => {
      offset = createUIValue(10);
      return <View testID="v" nativeID="x" {...({ strokeDashoffset: offset } as object)} />;
    });
    const v = fabric.findByTestID(ROOT, "v");
    expect(v.props).not.toHaveProperty("strokeDashoffset");
    expect(v.props.collapsable).toBe(false);
    expect(lastApplied("strokeDashoffset")).toBe(10);
    ui.run(() => offset.set(25));
    await tick();
    expect(lastApplied("strokeDashoffset")).toBe(25);
  });

  it("sends a plain value of a UI-owned prop to the UI thread, not the commit", async () => {
    let offset!: UIValue<number>;
    const [mode, setMode] = createSignal<"ui" | "plain">("plain");
    await mount(() => {
      offset = createUIValue(3);
      return <View testID="v" {...({ get strokeWidth() { return mode() === "ui" ? offset : 2; } } as object)} />;
    });
    expect(fabric.findByTestID(ROOT, "v").props.strokeWidth).toBe(2);
    fabric.runTask(() => {
      setMode("ui");
      flush();
    });
    expect(fabric.findByTestID(ROOT, "v").props).not.toHaveProperty("strokeWidth");
    expect(lastApplied("strokeWidth")).toBe(3);
    fabric.runTask(() => {
      setMode("plain");
      flush();
    });
    expect(lastApplied("strokeWidth")).toBe(2);
    expect(fabric.findByTestID(ROOT, "v").props).not.toHaveProperty("strokeWidth");
  });
});
