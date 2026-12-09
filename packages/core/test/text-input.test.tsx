import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { TextInput, chain, filter, upperCase, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { installTestUILayer, type TestUILayer } from "@vipierozan99/solid-native-core/ui/testing";

const ROOT = 31;
let fabric: FakeFabric;
let ui: TestUILayer;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUILayer();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

/** A keystroke, as native sends it: the UI thread's handlers first, then JS's. */
const change = (text: string, eventCount: number, cursor = text.length) => {
  const input = fabric.findByTestID(ROOT, "input");
  const payload = { text, eventCount, selection: { start: cursor, end: cursor } };
  ui.emit(input.tag, "topChange", payload);
  fabric.dispatchEvent(input, "topChange", payload);
};

const upper = chain(filter(/[A-Za-z0-9]/), upperCase);

/** The writes the "writes on the UI thread" test makes, as native gets them: `[tag, eventCount, text, start, end]`. */
const WRITES = (tag: number) => [[tag, 0, "ABC", 3, 3], [tag, 4, "ABCD", 4, 4], [tag, 4, null, 1, 1], [tag, 4, "", 0, 0]];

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

  it("writes on the UI thread with the last event count, through the controller", async () => {
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" onChangeUI={upper} ref={(h) => (handle = h)} />);
    const tag = fabric.findByTestID(ROOT, "input").tag;
    expect(await handle.setText("ab-c")).toEqual({ applied: true, text: "ABC", selection: { start: 3, end: 3 } });
    expect(handle.text).toBe("ABC");
    change("ABCd", 4);
    expect(handle.text).toBe("ABCD");
    await handle.setSelection(1);
    // The same text and selection as now: nothing to send.
    await handle.setText("ABCD", { start: 1 });
    await handle.clear();
    expect(ui.texts.map(([t, count, text, start, end]) => [t, count, text, start, end])).toEqual(WRITES(tag));
    // Writes don't go through view commands.
    expect(fabric.commands).toEqual([]);
  });

  it("gives every ref the handle, and a write before the input exists is its starting text", async () => {
    const seen: string[] = [];
    await mount(() => (
      <TextInput
        testID="input"
        ref={[(h) => void h.setText("draft"), (h) => seen.push(h.text)]}
      />
    ));
    const input = fabric.findByTestID(ROOT, "input");
    expect(input.props.text).toBe("draft");
    expect(seen).toEqual(["draft"]);
    expect(fabric.commands).toEqual([]);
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

  it("carries the cursor over a rewrite, and reports only real changes", async () => {
    const seen: string[] = [];
    await mount(() => <TextInput testID="input" onChangeUI={upper} onChangeText={(t) => seen.push(t)} />);
    const tag = fabric.findByTestID(ROOT, "input").tag;
    // Typed "x" after "a-b" with the cursor at 4 of "a-bx-c": the "-" before it go, so 3.
    change("a-bx-c", 2, 4);
    expect(seen).toEqual(["ABXC"]);
    expect(ui.texts.map(([t, count, text, start, end]) => [t, count, text, start, end])).toEqual([[tag, 2, "ABXC", 3, 3]]);
    // A refused keystroke (here: a forbidden character, all of it filtered) changes nothing.
    change("ABXC!", 4);
    expect(seen).toEqual(["ABXC"]);
  });

  it("refuses a change when the controller returns prev", async () => {
    let handle!: TextInputHandle;
    await mount(() => (
      <TextInput
        testID="input"
        defaultValue="abc"
        onChangeUI={(next, prev) => (next.text.length > 3 ? prev : undefined)}
        ref={(h) => (handle = h)}
      />
    ));
    const tag = fabric.findByTestID(ROOT, "input").tag;
    change("abcd", 2);
    expect(handle.text).toBe("abc");
    expect(ui.texts.map(([t, count, text, start, end]) => [t, count, text, start, end])).toEqual([[tag, 2, "abc", 3, 3]]);
  });

  it("says in dev, once, when the input is React Native's own (core's package isn't first)", async () => {
    await mount(() => <TextInput testID="input" onChangeUI={upper} />);
    ui.textInputs.set(fabric.findByTestID(ROOT, "input").tag, { kind: 0 });
    expect(() => change("ab", 2)).toThrow(/SolidCorePackage\.first\(PackageList\(this\)\.packages\)/);
    // The controller still runs, after the edit (as on iOS).
    expect(ui.texts.map(([, , text]) => text)).toEqual(["AB"]);
    expect(() => change("ABc", 4)).not.toThrow();
  });

  it("keeps the JS selection current from selection events, when asked for", async () => {
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" defaultValue="hello" onSelectionChange={() => {}} ref={(h) => (handle = h)} />);
    const input = fabric.findByTestID(ROOT, "input");
    expect(input.props.onSelectionChange).toBe(true);
    fabric.dispatchEvent(input, "topSelectionChange", { selection: { start: 1, end: 3 } });
    expect(handle.selection).toEqual({ start: 1, end: 3 });
    change("hello!", 2);
    expect(handle.selection).toEqual({ start: 6, end: 6 });
  });

  it("tracks focus", async () => {
    let handle!: TextInputHandle;
    await mount(() => <TextInput testID="input" ref={(h) => (handle = h)} />);
    const input = fabric.findByTestID(ROOT, "input");
    expect(handle.focused).toBe(false);
    fabric.dispatchEvent(input, "topFocus", {});
    expect(handle.focused).toBe(true);
    expect(handle.isFocused()).toBe(true);
    fabric.dispatchEvent(input, "topBlur", {});
    expect(handle.focused).toBe(false);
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
    // Cursor moves are always asked for: the UI side follows them (they stay on the UI thread).
    expect(input.props.onSelectionChange).toBe(true);
    fabric.dispatchEvent(input, "topKeyPress", { key: "Enter" });
    fabric.dispatchEvent(input, "topContentSizeChange", { contentSize: { width: 200, height: 44 } });
    expect(seen).toEqual(["key Enter", "size 44"]);
  });
});
