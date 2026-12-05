import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { ScrollView, View } from "@solid-native/core";
import { createUIValue, type UIValue } from "../src/core";
import { pan, type PanEvent } from "../src/gestures";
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

function lastApplied(key: string): unknown {
  for (let i = ui.applied.length - 1; i >= 0; i--) {
    for (const update of ui.applied[i]!.updates) if (key in update.props) return update.props[key];
  }
  return undefined;
}

function touch(id: number, x: number, y: number, t: number) {
  const point = { identifier: id, pageX: x, pageY: y, locationX: x, locationY: y, target: 0, timestamp: t };
  return { ...point, touches: [point], changedTouches: [point] };
}

describe("UI-thread events", () => {
  it("runs an onScrollUI worklet on the UI thread, never in JS, and stops listening on removal", async () => {
    const [shown, setShown] = createSignal(true);
    let y!: UIValue<number>;
    let jsScrolls = 0;
    await mount(() => {
      y = createUIValue(0);
      return (
        <View>
          <Show when={shown()}>
            <ScrollView
              testID="list"
              onScroll={() => jsScrolls++}
              onScrollUI={(event: { contentOffset: { y: number } }) => y.set(event.contentOffset.y)}
            >
              <View style={{ height: 2000 }} />
            </ScrollView>
          </Show>
          <View testID="header" style={{ opacity: y }} />
        </View>
      );
    });
    const list = fabric.findByTestID(ROOT, "list");
    expect(list.viewName).toBe("RCTScrollView");
    expect(list.props).not.toHaveProperty("onScrollUI");
    expect(ui.listening).toEqual([["listen", list.tag, "topScroll"]]);

    ui.emit(list.tag, "topScroll", { contentOffset: { x: 0, y: 42 } });
    await tick();
    expect(lastApplied("opacity")).toBe(42);
    expect(jsScrolls).toBe(0);

    fabric.runTask(() => {
      setShown(false);
      flush();
    });
    expect(ui.listening.at(-1)).toEqual(["unlisten", list.tag, "topScroll"]);
    expect(ui.graph.size.listening).toBe(0);
  });

  it("recognizes a pan from touches, past minDistance, with velocity", async () => {
    let x!: UIValue<number>;
    const seen: string[] = [];
    await mount(() => {
      x = createUIValue(0);
      return (
        <View
          testID="card"
          style={{ transform: [{ translateX: x }] }}
          {...pan({
            minDistance: 10,
            onStart: () => void seen.push("start"),
            onUpdate: (e: PanEvent) => x.set(e.translationX),
            onEnd: (e: PanEvent, cancelled: boolean) => void seen.push(`end ${e.translationX} ${e.velocityX} ${cancelled}`),
          })}
        />
      );
    });
    const card = fabric.findByTestID(ROOT, "card").tag;
    expect(ui.listening.map(([, , type]) => type).sort()).toEqual([
      "topTouchCancel",
      "topTouchEnd",
      "topTouchMove",
      "topTouchStart",
    ]);

    ui.emit(card, "topTouchStart", touch(1, 100, 100, 0));
    ui.emit(card, "topTouchMove", touch(1, 105, 100, 16));
    expect(seen).toEqual([]);
    ui.emit(card, "topTouchMove", touch(1, 120, 100, 32));
    ui.emit(card, "topTouchMove", touch(1, 140, 100, 48));
    await tick();
    expect(lastApplied("transform")).toEqual([{ translateX: 40 }]);
    ui.emit(card, "topTouchEnd", touch(1, 140, 100, 64));
    expect(seen).toEqual(["start", "end 40 1250 false"]);

    // Another finger's events don't move it; a new touch starts over.
    ui.emit(card, "topTouchStart", touch(2, 0, 0, 100));
    ui.emit(card, "topTouchCancel", touch(3, 50, 0, 116));
    ui.emit(card, "topTouchMove", touch(2, 30, 0, 132));
    ui.emit(card, "topTouchCancel", touch(2, 30, 0, 148));
    expect(seen.at(-1)).toBe("end 30 937.5 true");
  });
});
