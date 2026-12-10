import { describe, expect, it } from "vitest";
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View, type TextInputHandle } from "@vipierozan99/solid-native-core";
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

describe("keyboardShouldPersistTaps", () => {
  async function tapSend(mode?: "handled" | "always") {
    const log: string[] = [];
    render(() => (
      <ScrollView keyboardShouldPersistTaps={mode}>
        <TextInput testID="message" onBlur={() => log.push("blur")} />
        <Pressable onPress={() => log.push("press")}>
          <Text>Send</Text>
        </Pressable>
      </ScrollView>
    ));
    fireEvent(screen.getByTestId("message"), "focus");
    native.showKeyboard();
    fireEvent.press(screen.getByText("Send"));
    // The scroll view hides the keyboard a task after the touch ends, as on device.
    await new Promise((resolve) => setTimeout(resolve, 0));
    return log;
  }

  it("never (the default): the first tap only hides the keyboard", async () => {
    expect(await tapSend()).toEqual(["blur"]);
    expect(Keyboard.isVisible()).toBe(false);
  });

  it("handled: a press takes the tap, and the keyboard stays", async () => {
    expect(await tapSend("handled")).toEqual(["press"]);
    expect(Keyboard.isVisible()).toBe(true);
  });
});

describe("a keyboard shown before render", () => {
  it("is up for what render mounts, as native's state is the test's", () => {
    native.showKeyboard(300);
    render(() => <Text testID="kb">{`${Keyboard.isVisible()} ${Keyboard.metrics()?.height}`}</Text>);
    expect(screen.getByTestId("kb")).toHaveTextContent("true 300");
  });
});
