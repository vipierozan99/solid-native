import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { TextInput, type TextInputHandle } from "@solid-native/core";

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

  it("puts the cursor after the formatted text before it", async () => {
    const seen: string[] = [];
    await mount(() => <TextInput testID="input" format={upper} onChangeText={(t) => seen.push(t)} />);
    const tag = fabric.findByTestID(ROOT, "input").tag;
    // Typed "x" after "a-b" with the cursor at 4 of "a-bx-c".
    change("a-bx-c", 2, 4);
    expect(seen).toEqual(["ABXC"]);
    expect(fabric.commands).toEqual([[tag, "setTextAndSelection", [2, "ABXC", 3, 3]]]);
  });
});
