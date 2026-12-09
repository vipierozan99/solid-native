import { createSignal, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { Button, Pressable, Switch, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { act, fireEvent, render, screen } from "@vipierozan99/solid-native-testing";

describe("matchers", () => {
  it("toBeOnTheScreen and toBeVisible", () => {
    const [shown, setShown] = createSignal(true);
    render(() => (
      <View>
        <Show when={shown()}>
          <Text>Toast</Text>
        </Show>
        <View style={{ opacity: 0 }}>
          <Text>Faded</Text>
        </View>
        <View style={{ display: "none" }}>
          <Text>Gone</Text>
        </View>
      </View>
    ));
    const toast = screen.getByText("Toast");
    expect(toast).toBeOnTheScreen();
    expect(toast).toBeVisible();
    expect(screen.getByText("Faded")).not.toBeVisible();
    expect(screen.getByText("Gone", { includeHiddenElements: true })).not.toBeVisible();
    act(() => setShown(false));
    expect(toast).not.toBeOnTheScreen();
    expect(() => expect(toast).toBeOnTheScreen()).toThrow("expected a view no longer on the screen");
  });

  it("toHaveTextContent, a TextInput's too", () => {
    render(() => (
      <View>
        <Text testID="greeting">
          Hello, <Text>Ada</Text>
        </Text>
        <TextInput testID="name" defaultValue="Ada" />
      </View>
    ));
    expect(screen.getByTestId("greeting")).toHaveTextContent("Hello, Ada");
    expect(screen.getByTestId("greeting")).toHaveTextContent("Ada", { exact: false });
    expect(screen.getByTestId("greeting")).toHaveTextContent(/hello/i);
    expect(screen.getByTestId("greeting")).not.toHaveTextContent("Ada");
    fireEvent.changeText(screen.getByTestId("name"), "Grace");
    expect(screen.getByTestId("name")).toHaveTextContent("Grace");
    expect(() => expect(screen.getByTestId("greeting")).toHaveTextContent("Bye")).toThrow(/to have text .*"Bye".*, it has .*"Hello, Ada"/);
  });

  it("toBeDisabled and toBeEnabled, from the element or what's around it", () => {
    render(() => (
      <View>
        <Button title="Save" disabled onPress={() => {}} />
        <Pressable onPress={() => {}}>
          <Text>Open</Text>
        </Pressable>
        <TextInput testID="locked" editable={false} />
        <Switch testID="sw" disabled value={false} />
      </View>
    ));
    expect(screen.getByText("Save")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Open")).toBeEnabled();
    expect(screen.getByTestId("locked")).toBeDisabled();
    expect(screen.getByTestId("sw")).toBeDisabled();
  });

  it("toBeChecked and toBeSelected", () => {
    render(() => (
      <View>
        <Switch testID="on" value={true} />
        <Switch testID="off" value={false} />
        <Pressable role="checkbox" accessibilityState={{ checked: true }} testID="box" onPress={() => {}} />
        <Pressable role="tab" accessibilityState={{ selected: true }} testID="tab" onPress={() => {}} />
      </View>
    ));
    expect(screen.getByTestId("on")).toBeChecked();
    expect(screen.getByTestId("off")).not.toBeChecked();
    expect(screen.getByTestId("box")).toBeChecked();
    expect(screen.getByTestId("tab")).toBeSelected();
  });

  it("toHaveStyle compares colors after processing, and toHaveProp", () => {
    render(() => <View testID="card" style={[{ backgroundColor: "red", padding: 8 }, { borderRadius: 4 }]} accessibilityLabel="Card" />);
    const card = screen.getByTestId("card");
    expect(card).toHaveStyle({ backgroundColor: "red", padding: 8 });
    expect(card).toHaveStyle({ borderRadius: 4 });
    expect(card).not.toHaveStyle({ backgroundColor: "blue" });
    expect(() => expect(card).toHaveStyle({ padding: 10 })).toThrow(/padding is \S*8/);
    expect(card).toHaveProp("accessibilityLabel", "Card");
    expect(card).toHaveProp("testID");
    expect(card).not.toHaveProp("onLayout");
  });

  it("toHaveAccessibleName", () => {
    render(() => (
      <Pressable testID="close" aria-label="Close dialog" onPress={() => {}}>
        <Text>×</Text>
      </Pressable>
    ));
    expect(screen.getByTestId("close")).toHaveAccessibleName("Close dialog");
  });

  it("says when it isn't given an element", () => {
    render(() => <View />);
    expect(() => expect(screen.queryByText("Missing")).toBeOnTheScreen()).toThrow("expected a TestElement from a query (getByText, getByTestId, …), got null");
  });
});

describe("more of RN Testing Library's matchers", () => {
  it("toHaveDisplayValue, toContainElement, toBeEmptyElement", () => {
    render(() => (
      <View testID="form">
        <TextInput testID="name" defaultValue="Ada" />
        <View testID="spacer" />
      </View>
    ));
    expect(screen.getByTestId("name")).toHaveDisplayValue("Ada");
    fireEvent.changeText(screen.getByTestId("name"), "Grace");
    expect(screen.getByTestId("name")).toHaveDisplayValue(/^Gr/);
    expect(screen.getByTestId("form")).toContainElement(screen.getByTestId("name"));
    expect(screen.getByTestId("spacer")).not.toContainElement(screen.getByTestId("name"));
    expect(screen.getByTestId("spacer")).toBeEmptyElement();
    expect(screen.getByTestId("form")).not.toBeEmptyElement();
    expect(() => expect(screen.getByTestId("spacer")).toHaveDisplayValue("x")).toThrow("isn't a TextInput");
  });

  it("toBeExpanded, toBeCollapsed, toBeBusy, toBePartiallyChecked, toHaveAccessibilityValue", () => {
    const [open, setOpen] = createSignal(false);
    render(() => (
      <View>
        <Pressable testID="section" aria-expanded={open()} onPress={() => setOpen(!open())} />
        <View testID="list" aria-busy />
        <View testID="all" role="checkbox" aria-checked="mixed" />
        <View testID="rating" role="slider" aria-valuemin={0} aria-valuemax={5} aria-valuenow={3} aria-valuetext="3 of 5" />
      </View>
    ));
    expect(screen.getByTestId("section")).toBeCollapsed();
    fireEvent.press(screen.getByTestId("section"));
    expect(screen.getByTestId("section")).toBeExpanded();
    expect(screen.getByTestId("list")).toBeBusy();
    expect(screen.getByTestId("all")).toBePartiallyChecked();
    expect(screen.getByTestId("all")).not.toBeChecked();
    expect(screen.getByTestId("rating")).toHaveAccessibilityValue({ now: 3, max: 5, text: /of 5/ });
    expect(screen.getByTestId("rating")).not.toHaveAccessibilityValue({ now: 4 });
  });
});
