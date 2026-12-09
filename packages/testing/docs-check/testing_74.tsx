// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@vipierozan99/solid-native-testing";

it("counts taps", () => {
  render(() => <App />);
  fireEvent.press(screen.getByText("Tapped 0 times"));
  expect(screen.getByTestId("count").text).toBe("Tapped 1 times");
});

export {};
