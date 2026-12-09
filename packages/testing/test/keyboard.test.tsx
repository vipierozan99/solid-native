import { describe, expect, it } from "vitest";
import { Keyboard, KeyboardAvoidingView, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { KeyboardProvider, keyboardHeight } from "@vipierozan99/solid-native-animated";
import { fireEvent, getUIThread, native, render, screen } from "@vipierozan99/solid-native-testing";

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
    const footer = screen.getByTestId("footer").tag;
    const applied = getUIThread()!.applied.flatMap((batch) => batch.updates).filter((u) => u.tag === footer);
    expect(applied.at(-1)?.props).toEqual({ transform: [{ translateY: 280 + run }] });
  });
});
