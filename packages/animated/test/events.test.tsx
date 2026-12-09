import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { ScrollView, TextInput, View, chain, filter, upperCase, type TextInputHandle } from "@vipierozan99/solid-native-core";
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

  it("runs a TextInput's controller on the UI thread, and JS gets its result without a write of its own", async () => {
    const seen: string[] = [];
    await mount(() => <TextInput testID="input" onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase)} onChangeText={(t) => seen.push(t)} />);
    const input = fabric.findByTestID(ROOT, "input");
    // JS has its own onChange, so the event still reaches it; cursor moves stay on the UI thread.
    expect(ui.listening).toContainEqual(["listen", input.tag, "topChange", false]);
    expect(ui.listening).toContainEqual(["listen", input.tag, "topSelectionChange", true]);
    expect(input.props.onSelectionChange).toBe(true);

    const typed = { text: "a-bx-c", eventCount: 2, selection: { start: 4, end: 4 } };
    ui.emit(input.tag, "topChange", typed);
    // After the keystroke (deferred), with the change's count.
    expect(ui.texts).toEqual([[input.tag, 2, "ABXC", 3, 3, false, true]]);
    // Already as the controller wants it: nothing to write.
    ui.emit(input.tag, "topChange", { text: "ABXC", eventCount: 4, selection: { start: 4, end: 4 } });
    expect(ui.texts).toHaveLength(1);

    fabric.dispatchEvent(input, "topChange", typed);
    expect(seen).toEqual(["ABXC"]);
    expect(fabric.commands).toEqual([]);
  });

  it("ends the keyboard's word in progress when the controller changes the text under it", async () => {
    await mount(() => <TextInput testID="input" onChangeUI={filter(/[a-z]/)} />);
    const input = fabric.findByTestID(ROOT, "input");
    ui.textInputs.set(input.tag, { composing: [0, 3] });
    ui.emit(input.tag, "topChange", { text: "abc", eventCount: 2, selection: { start: 3, end: 3 } });
    expect(ui.texts).toEqual([]);
    ui.emit(input.tag, "topChange", { text: "abc1", eventCount: 4, selection: { start: 4, end: 4 } });
    expect(ui.texts).toEqual([[input.tag, 4, "abc", 3, 3, true, true]]);
  });

  it("runs a controller that waited for the word when the keyboard ends it without a change", async () => {
    const seen: string[] = [];
    await mount(() => <TextInput testID="input" onChangeUI={upperCase} onChangeText={(t, info) => seen.push(`${t}${info.composing ? "…" : ""}`)} />);
    const input = fabric.findByTestID(ROOT, "input");
    await tick();
    expect(ui.listening).toContainEqual(["listen", input.tag, "topComposingEnd", false]);
    ui.textInputs.set(input.tag, { composing: [0, 2] });
    const typed = { text: "ab", eventCount: 2, selection: { start: 2, end: 2 } };
    ui.emit(input.tag, "topChange", typed);
    fabric.dispatchEvent(input, "topChange", typed);
    expect(ui.texts).toEqual([]);
    expect(seen).toEqual(["ab…"]);
    // finishComposingText: the spans go, the text stays, and core's Android library says so.
    ui.textInputs.set(input.tag, {});
    ui.emit(input.tag, "topComposingEnd", { target: input.tag });
    expect(ui.texts).toEqual([[input.tag, 2, "AB", 2, 2, false, true]]);
    fabric.dispatchEvent(input, "topComposingEnd", { target: input.tag });
    expect(seen).toEqual(["ab…", "AB"]);
    // Once only: a second end (or one after a committed word) has nothing to do.
    ui.emit(input.tag, "topComposingEnd", { target: input.tag });
    expect(ui.texts).toHaveLength(1);
  });

  it("runs the controller on cursor moves, but not on a keystroke's or a write's own", async () => {
    // Keeps the cursor at the end.
    await mount(() => (
      <TextInput
        testID="input"
        defaultValue="$1.00"
        onChangeUI={(next) => ({ selection: { start: next.text.length } })}
      />
    ));
    const input = fabric.findByTestID(ROOT, "input");
    await tick();
    ui.emit(input.tag, "topSelectionChange", { selection: { start: 1, end: 1 } });
    expect(ui.texts).toEqual([[input.tag, 0, null, 5, 5, false, true]]);
    // The keystroke's own selection event: the change handler already decided.
    ui.emit(input.tag, "topChange", { text: "$1.005", eventCount: 2, selection: { start: 6, end: 6 } });
    ui.emit(input.tag, "topSelectionChange", { selection: { start: 6, end: 6 } });
    // A write's (native says it's busy): skipped.
    ui.textInputs.set(input.tag, { busy: true });
    ui.emit(input.tag, "topSelectionChange", { selection: { start: 2, end: 2 } });
    expect(ui.texts).toHaveLength(1);
  });

  it("writes from JS on the UI thread: through the controller, refused if the user typed first", async () => {
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" onChangeUI={upperCase} ref={(h) => (handle = h)} />);
    const input = fabric.findByTestID(ROOT, "input");
    await tick();
    expect(await handle.setText("abc")).toEqual({ applied: true, text: "ABC", selection: { start: 3, end: 3 } });
    expect(ui.texts.at(-1)).toEqual([input.tag, 0, "ABC", 3, 3, false, false]);
    expect(handle.text).toBe("ABC");
    expect(handle.readText().text).toBe("ABC");
    // The same again: nothing sent.
    expect((await handle.setText("ABC")).applied).toBe(true);
    expect(ui.texts).toHaveLength(1);
    // The user typed, and JS hasn't had the event yet: refused, the typing stays.
    ui.emit(input.tag, "topChange", { text: "ABCD", eventCount: 2, selection: { start: 4, end: 4 } });
    expect(await handle.setText("xyz")).toEqual({ applied: false, text: "ABCD", selection: { start: 4, end: 4 } });
    // Once JS has seen it (readText counts), a write goes through.
    expect(handle.readText().text).toBe("ABCD");
    expect((await handle.setText("xyz")).applied).toBe(true);
    expect(ui.texts.at(-1)).toEqual([input.tag, 2, "XYZ", 3, 3, false, false]);
    // Native has seen a keystroke the UI side hasn't (in flight): native refuses.
    ui.textInputs.set(input.tag, { eventCount: 6 });
    expect((await handle.setText("q")).applied).toBe(false);
    expect(handle.text).toBe("XYZ");
  });

  it("reads the text synchronously from the UI side", async () => {
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" ref={(h) => (handle = h)} />);
    const input = fabric.findByTestID(ROOT, "input");
    await tick();
    ui.emit(input.tag, "topChange", { text: "typed", eventCount: 2, selection: { start: 5, end: 5 } });
    // JS hasn't had the event yet; the UI side has.
    expect(handle.text).toBe("");
    expect(handle.readText()).toEqual({ text: "typed", selection: { start: 5, end: 5 }, composing: null });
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
    ui.emit(notes, "topChange", { text: "one\ntwo", eventCount: 2, selection: { start: 7, end: 7 } });
    ui.emit(plain, "topChange", { text: "one", eventCount: 2, selection: { start: 3, end: 3 } });
    expect(ui.relayouts).toEqual([notes]);
    expect(ui.texts).toEqual([]);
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
