import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { TextInput, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 31;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

const change = (text: string, eventCount: number, cursor = text.length) =>
  fabric.dispatchEvent(fabric.findByTestID(ROOT, "input"), "topChange", {
    text,
    eventCount,
    selection: { start: cursor, end: cursor },
  });

const upper = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

describe("TextInput", () => {
  it("is an AndroidTextInput with its initial text, and reports changes", async () => {
    const seen: string[] = [];
    await mount(() => (
      <TextInput testID="input" defaultValue="hi" placeholder="Name" placeholderTextColor="red" onChangeText={(t) => seen.push(t)} />
    ));
    const input = fabric.findByTestID(ROOT, "input");
    expect(input.viewName).toBe("AndroidTextInput");
    expect(input.props).toMatchObject({ text: "hi", mostRecentEventCount: 0, placeholder: "Name", placeholderTextColor: -65536 });
    change("hi!", 2);
    expect(seen).toEqual(["hi!"]);
    expect(fabric.commands).toEqual([]);
  });

  it("writes through commands with the last event count, formatted", async () => {
    allowDiagnostics("SN_TEXT_INPUT_FORMAT_ON_JS");
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" format={upper} ref={(h) => (handle = h)} />);
    const tag = fabric.findByTestID(ROOT, "input").tag;
    handle.setText("ab-c");
    expect(handle.text).toBe("ABC");
    change("ABCd", 4);
    handle.setSelection(1);
    handle.clear();
    handle.focus();
    expect(fabric.commands).toEqual([
      [tag, "setTextAndSelection", [0, "ABC", 3, 3]],
      // No UI thread here: JS corrects the typed text itself.
      [tag, "setTextAndSelection", [4, "ABCD", 4, 4]],
      [tag, "setTextAndSelection", [4, null, 1, 1]],
      [tag, "setTextAndSelection", [4, "", 0, 0]],
      [tag, "focus", []],
    ]);
  });

  it("asks for focus again while the keyboard stays down, until the input loses focus", async () => {
    vi.useFakeTimers();
    try {
      let handle!: TextInputHandle;
      dispose = render((() => <TextInput testID="input" ref={(h) => (handle = h)} />) as never, ROOT);
      await vi.advanceTimersByTimeAsync(0);
      const tag = fabric.findByTestID(ROOT, "input").tag;
      const focuses = () => fabric.commands.filter(([t, name]) => t === tag && name === "focus").length;
      handle.focus();
      expect(focuses()).toBe(1);
      // The keyboard never comes up here (no native side): each retry asks again.
      await vi.advanceTimersByTimeAsync(160);
      expect(focuses()).toBe(3);
      fabric.dispatchEvent(fabric.findByTestID(ROOT, "input"), "topBlur", {});
      await vi.advanceTimersByTimeAsync(1000);
      expect(focuses()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts the cursor after the formatted text before it", async () => {
    allowDiagnostics("SN_TEXT_INPUT_FORMAT_ON_JS");
    const seen: string[] = [];
    await mount(() => <TextInput testID="input" format={upper} onChangeText={(t) => seen.push(t)} />);
    const tag = fabric.findByTestID(ROOT, "input").tag;
    // Typed "x" after "a-b" with the cursor at 4 of "a-bx-c".
    change("a-bx-c", 2, 4);
    expect(seen).toEqual(["ABXC"]);
    expect(fabric.commands).toEqual([[tag, "setTextAndSelection", [2, "ABXC", 3, 3]]]);
  });

  it("sends the selection prop at creation and when it changes, not when it's only a new object", async () => {
    const [selection, setSelection] = createSignal<{ start: number; end?: number }>({ start: 0, end: 2 });
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" defaultValue="hello" selection={selection()} ref={(h) => (handle = h)} />);
    const input = fabric.findByTestID(ROOT, "input");
    // Selection events are on: the prop needs to know where the cursor is.
    expect(input.props.onSelectionChange).toBe(true);
    expect(fabric.commands).toEqual([[input.tag, "setTextAndSelection", [0, null, 0, 2]]]);

    setSelection({ start: 0, end: 2 });
    await nextCommit();
    setSelection({ start: 5 });
    await nextCommit();
    expect(fabric.commands).toEqual([
      [input.tag, "setTextAndSelection", [0, null, 0, 2]],
      [input.tag, "setTextAndSelection", [0, null, 5, 5]],
    ]);
    expect(handle.selection).toEqual({ start: 5, end: 5 });

    fabric.dispatchEvent(input, "topSelectionChange", { selection: { start: 1, end: 3 } });
    expect(handle.selection).toEqual({ start: 1, end: 3 });
    change("hello!", 2);
    expect(handle.selection).toEqual({ start: 6, end: 6 });
  });

  it("asks native for key presses and content sizes only when handled, and passes them on", async () => {
    const seen: string[] = [];
    await mount(() => (
      <TextInput
        testID="input"
        multiline
        onKeyPress={(e) => seen.push(`key ${(e.nativeEvent as { key: string }).key}`)}
        onContentSizeChange={(e) => seen.push(`size ${(e.nativeEvent as { contentSize: { height: number } }).contentSize.height}`)}
      />
    ));
    const input = fabric.findByTestID(ROOT, "input");
    expect(input.props).toMatchObject({ multiline: true, onKeyPress: true, onContentSizeChange: true });
    expect("onSelectionChange" in input.props).toBe(false);
    fabric.dispatchEvent(input, "topKeyPress", { key: "Enter" });
    fabric.dispatchEvent(input, "topContentSizeChange", { contentSize: { width: 200, height: 44 } });
    expect(seen).toEqual(["key Enter", "size 44"]);
  });
});
