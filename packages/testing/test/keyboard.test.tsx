import { describe, expect, it } from "vitest";
import { Keyboard, KeyboardAvoidingView, Pressable, Text, TextInput, View, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { KeyboardProvider, keyboardHeight } from "@vipierozan99/solid-native-animated";
import { fireEvent, native, render, screen } from "@vipierozan99/solid-native-testing";

describe("native.showKeyboard", () => {
  it("raises the keyboard for core's Keyboard and KeyboardAvoidingView", () => {
    render(() => (
      <KeyboardAvoidingView testID="kav" behavior="padding">
        <TextInput testID="input" />
      </KeyboardAvoidingView>
    ));
    fireEvent.layout(screen.getByTestId("kav"), { width: 400, height: 800 });
    native.showKeyboard(300);
    expect(Keyboard.isVisible()).toBe(true);
    expect(screen.getByTestId("kav")).toHaveStyle({ paddingBottom: 300 });
    native.hideKeyboard();
    expect(Keyboard.isVisible()).toBe(false);
  });

  it("starts each test with the keyboard down", () => {
    native.showKeyboard();
  });

  it("is down", () => {
    expect(Keyboard.isVisible()).toBe(false);
  });

  for (const run of [1, 2]) it(`moves animated's keyboardHeight under a KeyboardProvider (render ${run})`, () => {
    function Footer() {
      const height = keyboardHeight();
      return <View testID="footer" style={{ transform: [{ translateY: height }] }} />;
    }
    render(() => (
      <KeyboardProvider>
        <Text>Form</Text>
        <Footer />
      </KeyboardProvider>
    ));
    native.showKeyboard(280 + run);
    expect(screen.getByTestId("footer")).toHaveStyle({ transform: [{ translateY: 280 + run }] });
  });
});

describe("focus and blur from the app", () => {
  it("Keyboard.dismiss blurs the focused input (onEndEditing, onBlur) and the keyboard goes down", () => {
    const events: string[] = [];
    render(() => (
      <View>
        <TextInput testID="note" onEndEditing={() => events.push("end")} onBlur={() => events.push("blur")} />
        <Pressable onPress={() => Keyboard.dismiss()}>
          <Text>Done</Text>
        </Pressable>
      </View>
    ));
    fireEvent(screen.getByTestId("note"), "focus");
    native.showKeyboard();
    fireEvent.press(screen.getByText("Done"));
    expect(events).toEqual(["end", "blur"]);
    expect(Keyboard.isVisible()).toBe(false);
  });

  it("a handle's focus() and blur() reach onFocus and onBlur", () => {
    const events: string[] = [];
    let input!: TextInputHandle;
    render(() => <TextInput ref={(h) => (input = h)} onFocus={() => events.push("focus")} onBlur={() => events.push("blur")} />);
    input.focus();
    input.focus(); // already focused: nothing
    expect(input.isFocused()).toBe(true);
    input.blur();
    expect(events).toEqual(["focus", "blur"]);
    expect(input.isFocused()).toBe(false);
  });
});
