import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { ScrollView, TextInput, View } from "@vipierozan99/solid-native-core";
import { createUIValue, type UIValue } from "../src/core";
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
