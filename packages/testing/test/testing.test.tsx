import { createContext, createSignal, For, Show, useContext } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { Button, List, Modal, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { createUIValue, withTiming } from "@vipierozan99/solid-native-animated";
import { act, allowDiagnostics, fireEvent, getUIThread, native, render, renderHook, screen, userEvent, waitFor } from "@vipierozan99/solid-native-testing";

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

describe("role queries", () => {
  it("find accessible views by role and name: the label, else the text inside", () => {
    render(() => (
      <View>
        <Pressable role="button" onPress={() => {}}>
          <Text>Save</Text>
        </Pressable>
        <Pressable accessibilityRole="button" aria-label="Close dialog" onPress={() => {}}>
          <Text>×</Text>
        </Pressable>
        <Button title="Send" onPress={() => {}} />
        <Text role="heading">Settings</Text>
        <Text nativeID="mailLabel">Mail</Text>
        <Switch aria-labelledby="mailLabel" value={false} />
      </View>
    ));
    expect(screen.getByRole("button", { name: "Save" }).text).toBe("Save");
    expect(screen.getByRole("button", { name: "Close dialog" }).text).toBe("×");
    expect(screen.getByRole("button", { name: /send/i }).text).toBe("Send");
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.getByRole("heading").text).toBe("Settings");
    // A Switch is read without `accessible`; its name is the view it's labelled by.
    expect(screen.getByRole("switch", { name: "Mail" }).type).toBe("AndroidSwitch");
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(() => screen.getByRole("button", { name: "Delete" })).toThrow(/No view found by role "button" named "Delete"/);
    expect(() => screen.getByRole("button")).toThrow(/Found 3 views by role "button"/);
  });

  it("match the state: disabled, selected and busy are false when unset; checked and expanded only when set", () => {
    render(() => (
      <View>
        <Pressable role="tab" aria-selected onPress={() => {}}>
          <Text>One</Text>
        </Pressable>
        <Pressable role="tab" onPress={() => {}}>
          <Text>Two</Text>
        </Pressable>
        <Pressable role="checkbox" aria-checked="mixed" disabled onPress={() => {}}>
          <Text>All</Text>
        </Pressable>
        <View accessible role="slider" aria-valuenow={30} aria-valuemax={100} />
      </View>
    ));
    expect(screen.getByRole("tab", { selected: true }).text).toBe("One");
    expect(screen.getByRole("tab", { selected: false }).text).toBe("Two");
    expect(screen.getByRole("checkbox", { checked: "mixed", disabled: true }).text).toBe("All");
    expect(screen.queryByRole("checkbox", { checked: true })).toBeNull();
    // Not checkable: an unset `checked` doesn't match `false`.
    expect(screen.queryByRole("tab", { checked: false })).toBeNull();
    expect(screen.getByRole("slider", { value: { now: 30 } }).props.accessibilityValue).toMatchObject({ now: 30, max: 100 });
    expect(screen.queryByRole("slider", { value: { now: 31 } })).toBeNull();
  });

  it("leave out views a screen reader doesn't read: hidden ones, and views that aren't accessible", () => {
    render(() => (
      <View>
        <View aria-hidden>
          <Pressable role="button" onPress={() => {}}>
            <Text>Behind the dialog</Text>
          </Pressable>
        </View>
        <View role="button">
          <Text>Not accessible</Text>
        </View>
        <Pressable role="button" style={{ display: "none" }} onPress={() => {}}>
          <Text>Gone</Text>
        </Pressable>
      </View>
    ));
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(screen.getAllByRole("button", { includeHiddenElements: true }).map((e) => e.text)).toEqual(["Behind the dialog", "Gone"]);
  });

  it("findByRole waits for one", async () => {
    const [shown, setShown] = createSignal(false);
    render(() => (
      <Show when={shown()}>
        <Pressable role="button" onPress={() => {}}>
          <Text>Later</Text>
        </Pressable>
      </Show>
    ));
    setTimeout(() => act(() => setShown(true)), 20);
    expect((await screen.findByRole("button", { name: "Later" })).text).toBe("Later");
  });
});

describe("hidden views", () => {
  it("are left out of every query unless asked for, and a failed query says they match", () => {
    render(() => (
      <View>
        <Text testID="row">shown</Text>
        <View style={{ display: "none" }}>
          <Text testID="row">recycled</Text>
        </View>
      </View>
    ));
    expect(screen.getByTestId("row").text).toBe("shown");
    expect(screen.queryAllByText("recycled")).toEqual([]);
    expect(screen.getAllByTestId("row", { includeHiddenElements: true })).toHaveLength(2);
    expect(() => screen.getByText("recycled")).toThrow(/1 hidden view match/);
  });

  it("leave out a List's recycled rows", () => {
    const [items, setItems] = createSignal(["a", "b"]);
    render(() => (
      <List style={{ height: 400 }} each={items()} key={(item) => item}>
        {(item) => <Text testID={`row-${item()}`}>{item()}</Text>}
      </List>
    ));
    fireEvent.layout(screen.getByTestId("row-a"), { width: 100, height: 40 });
    act(() => setItems(["b"]));
    expect(screen.queryAllByTestId(/^row-/).map((row) => row.text)).toEqual(["b"]);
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

  it("presses a Pressable whose onPress unmounts it, and shows what onPress wrote", () => {
    const [shown, setShown] = createSignal(true);
    const [count, setCount] = createSignal(0);
    render(() => (
      <View>
        <Text testID="count">{`${count()}`}</Text>
        <Show when={shown()}>
          <Pressable
            testID="dismiss"
            onPress={() => {
              setCount(1);
              setShown(false);
            }}
          >
            <Text>Dismiss</Text>
          </Pressable>
        </Show>
      </View>
    ));
    fireEvent.press(screen.getByTestId("dismiss"));
    expect(screen.queryByTestId("dismiss")).toBeNull();
    expect(screen.getByTestId("count").text).toBe("1");
  });

  it("long-presses a Pressable whose onLongPress unmounts it", async () => {
    vi.useFakeTimers();
    try {
      const [shown, setShown] = createSignal(true);
      render(() => (
        <Show when={shown()}>
          <Pressable onLongPress={() => setShown(false)}>
            <Text>Hold to close</Text>
          </Pressable>
        </Show>
      ));
      await fireEvent.longPress(screen.getByText("Hold to close"));
      expect(screen.queryByText("Hold to close")).toBeNull();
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
          <TextInput testID="name" onChangeText={setName} onSubmitEditing={() => submitted.push(name())} />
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
      <ScrollView testID="list" onScroll={(e) => seen.push(e.nativeEvent.contentOffset.y)}
        onLayout={(e) => seen.push(e.nativeEvent.layout.width)}>
        <TextInput testID="input" onFocus={() => seen.push("focus")} />
      </ScrollView>
    ));
    fireEvent.scroll(screen.getByTestId("list"), 120);
    fireEvent.layout(screen.getByTestId("list"), { width: 300, height: 500 });
    fireEvent(screen.getByTestId("input"), "focus", { target: 0 });
    expect(seen).toEqual([120, 300, "focus"]);
  });
});

describe("the touch-target check", () => {
  it("is off with the made-up default sizes, and checks a layout the test gives", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const small = () => (
        <Pressable onPress={() => {}}>
          <Text>Tap</Text>
        </Pressable>
      );
      render(small);
      fireEvent.press(screen.getByText("Tap"));
      expect(info.mock.calls.flat().join(" ")).not.toMatch(/SN_SMALL_TOUCH_TARGET/);
      render(small, { layout: { width: 30, height: 30 } });
      fireEvent.press(screen.getByText("Tap"));
      expect(info.mock.calls.flat().join(" ")).toMatch(/SN_SMALL_TOUCH_TARGET/);
    } finally {
      info.mockRestore();
    }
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

describe("fireEvent's target", () => {
  it("passes an event its view has no handler for to the nearest view around it with one", () => {
    const onRefresh = vi.fn();
    render(() => (
      <ScrollView testID="feed" refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}>
        <Text>Post</Text>
      </ScrollView>
    ));
    fireEvent(screen.getByTestId("feed"), "refresh");
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("keeps it on the view when nothing around it handles it either", () => {
    render(() => <Text testID="t">x</Text>);
    expect(() => fireEvent(screen.getByTestId("t"), "refresh")).not.toThrow();
  });
});

describe("printing the screen", () => {
  it("shows a failed query the tree as JSX, with the names apps write", () => {
    render(() => (
      <View>
        <Text>Hello</Text>
        <Switch value testID="sw" />
      </View>
    ));
    expect(() => screen.getByText("Helo")).toThrow(
      [
        'No view found by text "Helo".',
        "",
        "<View>",
        "  <Text>",
        "    Hello",
        "  </Text>",
        '  <Switch accessibilityRole="switch" onChange testID="sw" enabled on />',
        "</View>",
      ].join("\n"),
    );
  });
});

describe("render's wrapper", () => {
  it("puts the app inside it: the providers the app's root has", () => {
    const Theme = createContext("light");
    const Label = () => <Text>{`theme: ${useContext(Theme)}`}</Text>;
    render(() => <Label />, { wrapper: (props) => <Theme value="dark">{props.children}</Theme> });
    expect(screen.getByText("theme: dark")).toBeOnTheScreen();
  });
});

describe("List's FlatList props", () => {
  it("pulls to refresh with onRefresh and refreshing, and passes the scroll events on", () => {
    const onRefresh = vi.fn();
    const ended = vi.fn();
    const [refreshing, setRefreshing] = createSignal(false);
    render(() => (
      <List testID="feed" each={["a", "b"]} onRefresh={onRefresh} refreshing={refreshing()} onMomentumScrollEnd={ended}>
        {(item) => <Text>{item()}</Text>}
      </List>
    ));
    fireEvent(screen.getByTestId("feed"), "refresh");
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() => setRefreshing(true));
    let layout = screen.getByTestId("feed").parent;
    while (layout && layout.type !== "AndroidSwipeRefreshLayout") layout = layout.parent;
    expect(layout?.props.refreshing).toBe(true);
    fireEvent(screen.getByTestId("feed"), "momentumScrollEnd", { contentOffset: { x: 0, y: 40 } });
    expect(ended.mock.calls[0]![0].nativeEvent.contentOffset.y).toBe(40);
  });

  it("runs onScrollUI on the UI thread", () => {
    const offsets: number[] = [];
    render(() => (
      <List testID="feed" each={["a"]} onScrollUI={(event) => void offsets.push(event.contentOffset.y)}>
        {(item) => <Text>{item()}</Text>}
      </List>
    ));
    fireEvent.scroll(screen.getByTestId("feed"), 120);
    expect(offsets).toEqual([120]);
  });
});

describe("userEvent", () => {
  it("runs RN Testing Library's userEvent calls", async () => {
    const user = userEvent.setup();
    const pressed: string[] = [];
    render(() => (
      <View>
        <TextInput testID="q" />
        <Pressable onPress={() => pressed.push("press")} onLongPress={() => pressed.push("long")}>
          <Text>Go</Text>
        </Pressable>
      </View>
    ));
    await user.type(screen.getByTestId("q"), "ca");
    await user.paste(screen.getByTestId("q"), "ts");
    expect(screen.getByTestId("q")).toHaveDisplayValue("cats");
    await user.clear(screen.getByTestId("q"));
    expect(screen.getByTestId("q")).toHaveDisplayValue("");
    await user.press(screen.getByText("Go"));
    await user.longPress(screen.getByText("Go"));
    expect(pressed).toEqual(["press", "long"]);
  });
});

describe("renderHook", () => {
  it("runs a primitive in a rendered tree, with the wrapper's contexts", () => {
    const Count = createContext(10);
    function createCounter() {
      const [count, setCount] = createSignal(useContext(Count));
      return { count, increment: () => setCount((c) => c + 1) };
    }
    const { result } = renderHook(createCounter, { wrapper: (props) => <Count value={5}>{props.children}</Count> });
    expect(result.current.count()).toBe(5);
    act(() => result.current.increment());
    expect(result.current.count()).toBe(6);
  });
});

describe("pointerEvents", () => {
  it("blocks a press as native's hit test does", () => {
    const pressed: string[] = [];
    const Button = (props: { name: string }) => (
      <Pressable onPress={() => pressed.push(props.name)}>
        <Text>{props.name}</Text>
      </Pressable>
    );
    render(() => (
      <View>
        <View pointerEvents="none">
          <Button name="under none" />
        </View>
        <View style={{ pointerEvents: "none" }}>
          <Button name="under style none" />
        </View>
        <View pointerEvents="box-only">
          <Button name="in box-only" />
        </View>
        <View pointerEvents="box-none">
          <Button name="in box-none" />
        </View>
      </View>
    ));
    for (const name of ["under none", "under style none", "in box-only", "in box-none"]) fireEvent.press(screen.getByText(name));
    expect(pressed).toEqual(["in box-none"]);
  });
});

describe("fireEvent(element, name) with RN Testing Library's names", () => {
  it("presses, types, toggles and scrolls as the helpers do", async () => {
    const log: string[] = [];
    render(() => (
      <View>
        <Pressable onPress={() => log.push("press")} onLongPress={() => log.push("long")}>
          <Text>Go</Text>
        </Pressable>
        <TextInput testID="name" onChangeText={(text) => log.push(`text ${text}`)} />
        <Switch testID="wifi" value={false} onValueChange={(on) => log.push(`switch ${on}`)} />
        <ScrollView testID="feed" onScroll={(e) => log.push(`scroll ${e.nativeEvent.contentOffset.y}`)}>
          <Text>Item</Text>
        </ScrollView>
      </View>
    ));
    fireEvent(screen.getByText("Go"), "press");
    await fireEvent(screen.getByText("Go"), "longPress");
    fireEvent(screen.getByTestId("name"), "changeText", "Ada");
    fireEvent(screen.getByTestId("wifi"), "valueChange", false); // already off: nothing
    fireEvent(screen.getByTestId("wifi"), "valueChange", true);
    fireEvent(screen.getByTestId("feed"), "scroll", { nativeEvent: { contentOffset: { x: 0, y: 50 } } });
    expect(log).toEqual(["press", "long", "text Ada", "switch true", "scroll 50"]);
  });
});

describe("act with an async callback", () => {
  it("commits what it writes after an await", async () => {
    const [count, setCount] = createSignal(0);
    render(() => <Text>{`Count ${count()}`}</Text>);
    await act(async () => {
      await Promise.resolve();
      setCount(1);
    });
    expect(screen.getByText("Count 1")).toBeOnTheScreen();
  });
});

describe("an open Modal", () => {
  it("hides what's behind it from queries, and touches don't reach it", async () => {
    const [open, setOpen] = createSignal(false);
    const presses: string[] = [];
    render(() => (
      <>
        <Pressable onPress={() => presses.push("behind")}>
          <Text>Behind</Text>
        </Pressable>
        <Pressable onPress={() => setOpen(true)}>
          <Text>Open</Text>
        </Pressable>
        <Modal visible={open()} onRequestClose={() => setOpen(false)}>
          <Text>In the modal</Text>
        </Modal>
      </>
    ));
    const behind = screen.getByText("Behind");
    fireEvent.press(screen.getByText("Open"));
    expect(await screen.findByText("In the modal")).toBeOnTheScreen();
    expect(screen.queryByText("Behind")).toBeNull();
    expect(screen.getByText("Behind", { includeHiddenElements: true })).toBeTruthy();
    fireEvent.press(behind);
    expect(presses).toEqual([]);
    native.pressBack();
    await waitFor(() => expect(screen.queryByText("In the modal")).toBeNull());
    fireEvent.press(screen.getByText("Behind"));
    expect(presses).toEqual(["behind"]);
  });
});

describe("the printed tree", () => {
  it("shows colors as hex, not as native's integers", () => {
    render(() => (
      <View style={{ backgroundColor: "rgba(0, 0, 0, 0.5)" }}>
        <Text style={{ color: "red" }}>Hi</Text>
      </View>
    ));
    const [view] = screen.toJSON() as unknown as [{ props: Record<string, unknown>; children: [{ props: Record<string, unknown> }] }];
    expect(view.props.backgroundColor).toBe("#00000080");
    expect(view.children[0].props.color).toBe("#ff0000");
  });
});

describe("pressIn and pressOut", () => {
  it("hold the press, then let it go without a press, as RN Testing Library's", async () => {
    const log: string[] = [];
    render(() => (
      <Pressable
        testID="p"
        onPressIn={() => log.push("in")}
        onPressOut={() => log.push("out")}
        onPress={() => log.push("press")}
        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
      >
        {(state) => <Text>{state.pressed ? "Down" : "Up"}</Text>}
      </Pressable>
    ));
    fireEvent(screen.getByTestId("p"), "pressIn");
    expect(screen.getByText("Down")).toBeOnTheScreen();
    expect(screen.getByTestId("p")).toHaveStyle({ opacity: 0.5 });
    await fireEvent(screen.getByTestId("p"), "pressOut");
    expect(screen.getByText("Up")).toBeOnTheScreen();
    expect(log).toEqual(["in", "out"]);
  });

  it("warns when the function child destructures pressed, which then never changes", () => {
    allowDiagnostics("SN_PRESSED_READ_ONCE");
    render(() => <Pressable onPress={() => {}}>{({ pressed }) => <Text>{pressed ? "Down" : "Up"}</Text>}</Pressable>);
  });
});
