import { createMemo, createProjection, createSignal, createStore, For } from "solid-js";
import { describe, expect, it } from "vitest";
import { Pressable, Text, View } from "@vipierozan99/solid-native-core";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { render, screen } from "@vipierozan99/solid-native-testing";

// State access (docs/testing.md, "App state"): a view's testID leads to the component that
// rendered it, and its signals, memos and stores are read and set by the names the babel preset
// gives them.

interface Item {
  id: string;
  done: boolean;
}

function createItems(initial: Item[]) {
  const [items, setItems] = createSignal(initial);
  const remaining = createMemo(() => items().filter((i) => !i.done).length);
  return { items, setItems, remaining };
}

function Row(props: { item: Item }) {
  const [pressed, setPressed] = createSignal(0);
  return (
    <Pressable testID={`row-${props.item.id}`} onPress={() => setPressed((n) => n + 1)}>
      <Text>{`${props.item.id}:${pressed()}`}</Text>
    </Pressable>
  );
}

function Screen() {
  const state = createItems([{ id: "a", done: false }]);
  const [settings, setSettings] = createStore({ theme: "light", sizes: { font: 14 } });
  const upper = createProjection((draft: { theme: string }) => void (draft.theme = settings.theme.toUpperCase()), { theme: "" });
  return (
    <View testID="screen">
      <Text testID="remaining">{`${state.remaining()} left`}</Text>
      <Text testID="theme">{`${settings.theme} ${settings.sizes.font} ${upper.theme}`}</Text>
      <For each={state.items()}>{(item) => <Row item={item} />}</For>
    </View>
  );
}

const [appTheme] = createSignal("system");

describe("state()", () => {
  it("lists the component's signals, memos and stores by name, in source order", () => {
    const { state } = render(() => <Screen />);
    const values = state("screen").values();
    expect(values.component).toBe("Screen");
    expect(values.entries.map((e) => [e.name, e.kind])).toEqual([
      ["createItems.items", "signal"],
      ["createItems.remaining", "memo"],
      ["settings", "store"],
      ["upper", "store"],
    ]);
    expect(values.entries[0]!.value).toEqual([{ id: "a", done: false }]);
    expect(values.entries[0]!.loc).toMatch(/^packages\/testing\/test\/state\.test\.tsx:\d+:\d+$/);
  });

  it("finds the component from any view it rendered, through built-ins", () => {
    const { state } = render(() => <Screen />);
    expect(state("remaining").values().component).toBe("Screen");
    // A row's view is rendered by Row, inside For.
    expect(state("row-a").values()).toMatchObject({ component: "Row", path: ["Screen", "Row"] });
  });

  it("passes over a layout component around the view, which has no state of its own", () => {
    function Section(props: { children: JSX.Element }) {
      return <View>{props.children}</View>;
    }
    function Form() {
      const [email] = createSignal("a@b.c");
      return (
        <Section>
          <Text testID="email">{email()}</Text>
        </Section>
      );
    }
    const { state } = render(() => <Form />);
    expect(state("email").values()).toMatchObject({ component: "Form", path: ["Form"] });
    expect(state("email").get("email")).toBe("a@b.c");
  });

  it("takes a component by name when a nearer one has state of its own", () => {
    function Collapsible(props: { children: JSX.Element }) {
      const [open] = createSignal(true);
      return <View>{open() ? props.children : null}</View>;
    }
    function Form() {
      const [email] = createSignal("a@b.c");
      return (
        <Collapsible>
          <Text testID="email">{email()}</Text>
        </Collapsible>
      );
    }
    const { state } = render(() => <Form />);
    expect(state("email").values().component).toBe("Collapsible");
    expect(state("email", { component: "Form" }).get("email")).toBe("a@b.c");
    expect(() => state("email", { component: "Profile" }).get("email")).toThrow(`The view isn't inside <Profile> (it's inside <Collapsible>, <Form>).`);
  });

  it("gets a value by full name, by the part after a dot, or a path into it", () => {
    const { state } = render(() => <Screen />);
    const screenState = state("screen");
    expect(screenState.get("createItems.remaining")).toBe(1);
    expect(screenState.get("remaining")).toBe(1);
    expect(screenState.get("settings.sizes.font")).toBe(14);
    expect(screenState.get("items.0.id")).toBe("a");
  });

  it("sets a signal, and what reads it commits", () => {
    const { state } = render(() => <Screen />);
    state("screen").set("items", [
      { id: "a", done: true },
      { id: "b", done: false },
      { id: "c", done: false },
    ]);
    expect(screen.getByTestId("remaining")).toHaveTextContent("2 left");
    expect(state("screen").get("remaining")).toBe(2);
    expect(screen.getByTestId("row-c")).toBeOnTheScreen();
  });

  it("sets a path in a signal's value or a store, and a whole store", () => {
    const { state } = render(() => <Screen />);
    const screenState = state("screen");
    screenState.set("items.0.done", true);
    expect(screen.getByTestId("remaining")).toHaveTextContent("0 left");
    screenState.set("settings.sizes.font", 18);
    expect(screen.getByTestId("theme")).toHaveTextContent("light 18 LIGHT");
    screenState.set("settings", { theme: "dark", sizes: { font: 12 } });
    expect(screen.getByTestId("theme")).toHaveTextContent("dark 12 DARK");
  });

  it("refuses to set a memo or a projection, naming what they derive from", () => {
    const { state } = render(() => <Screen />);
    expect(() => state("screen").set("remaining", 5)).toThrow(`"createItems.remaining" is a memo: it derives from createItems.items. Set those instead.`);
    expect(() => state("screen").set("upper", { theme: "X" })).toThrow(/"upper" is a projection/);
  });

  it("picks one of several views with the same testID", () => {
    function Twice() {
      return (
        <>
          <Row item={{ id: "x", done: false }} />
          <Row item={{ id: "x", done: false }} />
        </>
      );
    }
    const { state } = render(() => <Twice />);
    state("row-x", { index: 1 }).set("pressed", 3);
    const [first, second] = screen.getAllByText(/^x:/);
    expect(first).toHaveTextContent("x:0");
    expect(second).toHaveTextContent("x:3");
    expect(state("row-x").get("pressed")).toBe(0);
    expect(state("row-x", { index: 1 }).get("pressed")).toBe(3);
  });

  it("says what's there when a name or testID doesn't match", () => {
    const { state } = render(() => <Screen />);
    expect(() => state("screen").get("nope")).toThrow(`No signal, memo or store "nope" in <Screen> (createItems.items, createItems.remaining, settings, upper).`);
    expect(() => state("missing").get("items")).toThrow(`No view has testID "missing".`);
    expect(() => state("row-a", { index: 2 }).get("pressed")).toThrow(`Only 1 views have testID "row-a" (asked for index 2).`);
  });

  it("reads and sets state made at a module's top level", () => {
    const { state } = render(() => <Text testID="t">{appTheme()}</Text>);
    expect(state(null).get("appTheme")).toBe("system");
    state(null).set("appTheme", "dark");
    expect(screen.getByTestId("t")).toHaveTextContent("dark");
    state(null).set("appTheme", "system");
  });

  it("dumps the component's state and the components below it", () => {
    const { state } = render(() => <Screen />);
    const dump = state("screen").dump();
    expect(dump).toMatch(/^<Screen> {3}packages\/testing\/test\/state\.test\.tsx:\d+:\d+\n/);
    expect(dump).toContain(`createItems.remaining  memo    1`);
    expect(dump).toContain(`settings               store   {"theme":"light","sizes":{"font":14}}`);
    expect(dump).toContain(`  upper                  store   {"theme":"LIGHT"}\n  <Row>: pressed = 0`);
  });
});
