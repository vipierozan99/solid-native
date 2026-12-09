import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, userEvent, waitFor } from "@vipierozan99/solid-native-testing";
import { App, ASYNC_DELAY_MS } from "../src/App";

// The playground's first screen, as its user sees it, through @vipierozan99/solid-native-testing
// (docs/testing.md). Fake timers: the long press and the page load wait on them.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("example app", () => {
  it("counts taps", async () => {
    render(() => <App />);
    const user = userEvent.setup();
    await user.press(screen.getByTestId("increment"));
    await user.press(screen.getByTestId("increment"));
    await user.press(screen.getByTestId("decrement"));
    expect(screen.getByTestId("count")).toHaveTextContent("Count: 1");
  });

  it("shows the pressed style while held, and adds 10 on a long press of +", async () => {
    render(() => <App />);
    const plus = () => screen.getByTestId("increment");
    const idle = plus().props.backgroundColor;
    fireEvent.pressIn(plus());
    expect(plus().props.backgroundColor).not.toBe(idle);
    await fireEvent.pressOut(plus());
    expect(plus().props.backgroundColor).toBe(idle);

    await fireEvent.longPress(plus());
    expect(screen.getByTestId("count")).toHaveTextContent("Count: 10");
  });

  it("adds, removes and reverses list items", async () => {
    render(() => <App />);
    const user = userEvent.setup();
    const items = () => screen.getByTestId("items").children.map((row) => row.text);
    expect(items()).toEqual(["Item 1", "Item 2", "Item 3"]);

    await user.press(screen.getByRole("button", { name: "Add" }));
    await user.press(screen.getByRole("button", { name: "Remove" }));
    await user.press(screen.getByRole("button", { name: "Reverse" }));
    expect(items()).toEqual(["Item 4", "Item 3", "Item 2"]);

    for (let i = 0; i < 3; i++) await user.press(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText("Empty")).toBeOnTheScreen();
  });

  it("loads the first page behind a fallback, then refreshes in place", async () => {
    render(() => <App />);
    expect(screen.getByText("Loading…")).toBeOnTheScreen();
    // waitFor advances fake timers rather than sleeping.
    expect(await screen.findByText("Page 1 loaded", {}, { timeout: ASYNC_DELAY_MS + 100 })).toBeOnTheScreen();

    await userEvent.setup().press(screen.getByRole("button", { name: "Next page" }));
    // The old page stays, dimmed, while the next one loads: no fallback again.
    expect(screen.getByText("Page 1 loaded")).toHaveStyle({ opacity: 0.4 });
    await waitFor(() => expect(screen.getByText("Page 2 loaded")).toHaveStyle({ opacity: 1 }), { timeout: ASYNC_DELAY_MS + 100 });
  });
});
