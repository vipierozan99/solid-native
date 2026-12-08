import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@vipierozan99/solid-native-testing";
import { App } from "../src/App";

// Unit tests run in Node against a fake native side: `pnpm test` (docs: @vipierozan99/solid-native-testing).
it("counts taps", () => {
  render(() => <App />);
  expect(screen.getByText("Tapped 0 times")).toBeTruthy();
  fireEvent.press(screen.getByTestId("count"));
  fireEvent.press(screen.getByText("Tapped 1 times"));
  expect(screen.getByTestId("count").text).toBe("Tapped 2 times");
});
