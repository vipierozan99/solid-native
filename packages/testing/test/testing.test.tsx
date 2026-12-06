import { createSignal, For, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { Pressable, ScrollView, Text, TextInput, View } from "@solid-native/core";
import { createUIValue, withTiming } from "@solid-native/animated";
import { act, fireEvent, getUIThread, render, screen, waitFor } from "@solid-native/testing";

function Counter() {
  const [count, setCount] = createSignal(0);
  return (
    <View>
      <Text testID="count">{`Count: ${count()}`}</Text>
      <Pressable testID="inc" onPress={() => setCount(count() + 1)}>
        <Text>Add one</Text>
      </Pressable>
    </View>
  );
}

describe("render and queries", () => {
  it("finds views by testID and by text, and reads their text", () => {
    render(() => <Counter />);
    expect(screen.getByTestId("count").text).toBe("Count: 0");
    expect(screen.getByText("Add one").type).toBe("RCTText");
    expect(screen.getByText(/^Count/).text).toBe("Count: 0");
    expect(screen.queryByText("Nope")).toBeNull();
    expect(() => screen.getByText("Nope")).toThrow(/No view found by text "Nope"/);
  });

  it("matches a text's whole content, nested texts included, and returns the outer text", () => {
    render(() => (
      <Text testID="outer">
        Hello <Text style={{ fontWeight: "bold" }}>world</Text>
      </Text>
    ));
    expect(screen.getByText("Hello world").props.testID).toBe("outer");
    expect(screen.getByText("world").props.fontWeight).toBe("bold");
  });

  it("finds inputs by placeholder and views by label, and throws on several matches for getBy", () => {
    render(() => (
      <View>
        <TextInput placeholder="Email" />
        <View accessibilityLabel="Avatar" />
        <Text>Same</Text>
        <Text>Same</Text>
      </View>
    ));
    expect(screen.getByPlaceholderText("Email").type).toBe("AndroidTextInput");
    expect(screen.getByLabelText("Avatar").type).toBe("RCTView");
    expect(() => screen.getByText("Same")).toThrow(/Found 2/);
    expect(screen.getAllByText("Same")).toHaveLength(2);
  });

  it("returns elements that stay current as the app changes", () => {
    render(() => <Counter />);
    const count = screen.getByTestId("count");
    fireEvent.press(screen.getByText("Add one"));
    expect(count.text).toBe("Count: 1");
  });

  it("unmounts with unmount(), and the last render on the next one", () => {
    const first = render(() => <Text>probe</Text>);
    first.unmount();
    expect(() => screen.getByText("probe")).toThrow(/Nothing is rendered/);
    render(() => <Text>probe</Text>);
    render(() => <Counter />);
    expect(screen.queryByText("probe")).toBeNull();
  });
});

describe("fireEvent", () => {
  it("presses a Pressable, or the pressable around a text", () => {
    const pressed = vi.fn();
    render(() => (
      <Pressable testID="button" onPress={pressed}>
        <Text>Go</Text>
      </Pressable>
    ));
    fireEvent.press(screen.getByTestId("button"));
    fireEvent.press(screen.getByText("Go"));
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it("long-presses, with fake timers", async () => {
    vi.useFakeTimers();
    try {
      const log: string[] = [];
      render(() => (
        <Pressable onPress={() => log.push("press")} onLongPress={() => log.push("long")}>
          <Text>Hold</Text>
        </Pressable>
      ));
      await fireEvent.longPress(screen.getByText("Hold"));
      expect(log).toEqual(["long"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws when nothing around the element can be pressed", () => {
    render(() => <Text>plain</Text>);
    expect(() => fireEvent.press(screen.getByText("plain"))).toThrow(/nothing pressable/);
  });

  it("types in a TextInput and submits it", () => {
    const submitted: string[] = [];
    function Form() {
      const [name, setName] = createSignal("");
      return (
        <View>
          <TextInput testID="name" value={name()} onChangeText={setName} onSubmitEditing={() => submitted.push(name())} />
          <Text testID="echo">{`Hi ${name()}`}</Text>
        </View>
      );
    }
    render(() => <Form />);
    fireEvent.changeText(screen.getByTestId("name"), "Ada");
    expect(screen.getByTestId("echo").text).toBe("Hi Ada");
    fireEvent.submitEditing(screen.getByTestId("name"));
    expect(submitted).toEqual(["Ada"]);
  });

  it("scrolls, sends layouts, and sends any event by name", () => {
    const seen: unknown[] = [];
    render(() => (
      <ScrollView testID="list" onScroll={(e) => seen.push((e.nativeEvent as { contentOffset: { y: number } }).contentOffset.y)}
        onLayout={(e) => seen.push((e.nativeEvent as { layout: { width: number } }).layout.width)}>
        <TextInput testID="input" onFocus={() => seen.push("focus")} />
      </ScrollView>
    ));
    fireEvent.scroll(screen.getByTestId("list"), 120);
    fireEvent.layout(screen.getByTestId("list"), { width: 300, height: 500 });
    fireEvent(screen.getByTestId("input"), "focus", { target: 0 });
    expect(seen).toEqual([120, 300, "focus"]);
  });
});

describe("waiting", () => {
  it("waits for what a promise shows, with real timers", async () => {
    function Loader() {
      const [data, setData] = createSignal<string | null>(null);
      setTimeout(() => setData("loaded"), 20);
      return (
        <Show when={data()} fallback={<Text>Loading</Text>}>
          {(value) => <Text>{value()}</Text>}
        </Show>
      );
    }
    render(() => <Loader />);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect((await screen.findByText("loaded")).text).toBe("loaded");
  });

  it("advances fake timers instead of sleeping", async () => {
    vi.useFakeTimers();
    try {
      function Later() {
        const [items, setItems] = createSignal<string[]>([]);
        setTimeout(() => setItems(["a", "b"]), 5_000);
        return <For each={items()}>{(item) => <Text>{item}</Text>}</For>;
      }
      render(() => <Later />);
      await waitFor(() => expect(screen.getAllByText(/^[ab]$/)).toHaveLength(2), { timeout: 6_000, interval: 1_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("act commits changes made from the test", () => {
    const [label, setLabel] = createSignal("before");
    render(() => <Text testID="label">{label()}</Text>);
    act(() => setLabel("after"));
    expect(screen.getByTestId("label").text).toBe("after");
  });
});

describe("animated", () => {
  it("runs UI values on the test UI thread: frames move them, and what they applied is readable", () => {
    function Box() {
      const x = createUIValue(0);
      return (
        <Pressable testID="move" onPress={() => x.set(withTiming(100))}>
          <View testID="box" style={{ transform: [{ translateX: x }] }} />
        </Pressable>
      );
    }
    render(() => <Box />);
    const ui = getUIThread()!;
    const box = screen.getByTestId("box");
    const translateX = () => {
      let last: unknown;
      for (const batch of ui.applied) for (const u of batch.updates) if (u.tag === box.tag && u.props.transform) last = u.props.transform;
      return (last as { translateX: number }[] | undefined)?.[0]?.translateX;
    };
    fireEvent.press(screen.getByTestId("move"));
    ui.frames();
    expect(translateX()).toBe(100);
  });
});
