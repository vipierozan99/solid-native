import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { ScrollView, TextInput, View } from "@solid-native/core";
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
    // A JS onScroll too: JS still gets the events.
    expect(ui.listening).toEqual([["listen", list.tag, "topScroll", false]]);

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
    // Claimed when it started (past minDistance), released at the end; touches always reach JS.
    expect(ui.responder).toEqual([
      [card, true],
      [card, false],
    ]);
    expect(ui.listening.every(([, , , consume]) => consume === false)).toBe(true);

    // Another finger's events don't move it; a new touch starts over.
    ui.emit(card, "topTouchStart", touch(2, 0, 0, 100));
    ui.emit(card, "topTouchCancel", touch(3, 50, 0, 116));
    ui.emit(card, "topTouchMove", touch(2, 30, 0, 132));
    ui.emit(card, "topTouchCancel", touch(2, 30, 0, 148));
    expect(seen.at(-1)).toBe("end 30 937.5 true");
  });

  it("with an axis, starts only along it and fails for the touch when it moves across first", async () => {
    const seen: string[] = [];
    await mount(() => (
      <View
        testID="row"
        {...pan({
          axis: "x",
          onStart: (e: PanEvent) => void seen.push(`start ${e.translationX}`),
          onEnd: (e: PanEvent) => void seen.push(`end ${e.translationX}`),
        })}
      />
    ));
    const row = fabric.findByTestID(ROOT, "row").tag;

    // Mostly vertical: fails at 10 dp across, and stays failed when it then moves sideways.
    ui.emit(row, "topTouchStart", touch(1, 100, 100, 0));
    ui.emit(row, "topTouchMove", touch(1, 104, 112, 16));
    ui.emit(row, "topTouchMove", touch(1, 160, 112, 32));
    ui.emit(row, "topTouchEnd", touch(1, 160, 112, 48));
    expect(seen).toEqual([]);
    expect(ui.responder).toEqual([]);

    // Mostly horizontal: starts at the default 10 dp along x.
    ui.emit(row, "topTouchStart", touch(2, 100, 100, 100));
    ui.emit(row, "topTouchMove", touch(2, 106, 103, 116));
    expect(seen).toEqual([]);
    ui.emit(row, "topTouchMove", touch(2, 88, 104, 132));
    ui.emit(row, "topTouchEnd", touch(2, 60, 104, 148));
    expect(seen).toEqual(["start -12", "end -40"]);
    expect(ui.responder).toEqual([
      [row, true],
      [row, false],
    ]);
  });

  it("formats a TextInput's text on the UI thread, and JS gets the same text without a write of its own", async () => {
    const seen: string[] = [];
    const upper = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
    await mount(() => <TextInput testID="input" format={upper} onChangeText={(t) => seen.push(t)} />);
    const input = fabric.findByTestID(ROOT, "input");
    // JS has its own onChange, so the event still reaches it.
    expect(ui.listening).toContainEqual(["listen", input.tag, "topChange", false]);

    const typed = { text: "a-bx-c", eventCount: 2, selection: { start: 4, end: 4 } };
    ui.emit(input.tag, "topChange", typed);
    expect(ui.texts).toEqual([[input.tag, 2, "ABXC", 3, 3]]);
    // Already formatted: nothing to write.
    ui.emit(input.tag, "topChange", { text: "ABXC", eventCount: 4, selection: { start: 4, end: 4 } });
    expect(ui.texts).toHaveLength(1);

    fabric.dispatchEvent(input, "topChange", typed);
    expect(seen).toEqual(["ABXC"]);
    expect(fabric.commands).toEqual([]);
  });

  it("lays a growing (multiline) TextInput out again on each change, from the UI thread", async () => {
    await mount(() => (
      <View>
        <TextInput testID="notes" multiline />
        <TextInput testID="plain" />
      </View>
    ));
    const notes = fabric.findByTestID(ROOT, "notes").tag;
    const plain = fabric.findByTestID(ROOT, "plain").tag;
    // Only the multiline one listens on the UI thread.
    expect(ui.listening.filter(([, , type]) => type === "topChange").map(([, tag]) => tag)).toEqual([notes]);
    ui.emit(notes, "topChange", { text: "one\ntwo", eventCount: 2, selection: { start: 7, end: 7 } });
    expect(ui.relayouts).toEqual([notes]);
    expect(ui.texts).toEqual([]);
    expect(plain).not.toBe(notes);
  });

  it("keeps events from JS when only a UI handler takes them, and tracks the JS handler", async () => {
    const [jsHandler, setJsHandler] = createSignal<(() => void) | undefined>(undefined);
    let y!: UIValue<number>;
    await mount(() => {
      y = createUIValue(0);
      return <View testID="list" onScroll={jsHandler()} onScrollUI={(e: { y: number }) => y.set(e.y)} />;
    });
    const list = fabric.findByTestID(ROOT, "list").tag;
    expect(ui.listening).toEqual([["listen", list, "topScroll", true]]);

    fabric.runTask(() => {
      setJsHandler(() => () => {});
      flush();
    });
    expect(ui.listening.at(-1)).toEqual(["listen", list, "topScroll", false]);

    fabric.runTask(() => {
      setJsHandler(undefined);
      flush();
    });
    expect(ui.listening.at(-1)).toEqual(["listen", list, "topScroll", true]);
  });
});
