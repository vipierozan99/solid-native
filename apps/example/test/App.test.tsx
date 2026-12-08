import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { App, ASYNC_DELAY_MS } from "../src/App";

const ROOT = 1;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let dispose: () => void;

const textOf = (node: FakeNode): string =>
  node.viewName === "RCTRawText" ? String(node.props.text) : node.children.map(textOf).join("");
const text = (testID: string) => textOf(fabric.findByTestID(ROOT, testID));
const tap = (testID: string) => gh.press(fabric.findByTestID(ROOT, testID));

beforeEach(async () => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
  dispose = render(() => <App />, ROOT);
  await vi.advanceTimersByTimeAsync(0);
});

afterEach(() => {
  dispose();
  vi.useRealTimers();
});

describe("example app", () => {
  it("counts taps", () => {
    tap("increment");
    tap("increment");
    tap("decrement");
    expect(text("count")).toBe("Count: 1");
  });

  it("adds 10 on a long press of +, and shows the pressed style while held", async () => {
    const button = () => fabric.findByTestID(ROOT, "increment");
    const idleColor = button().props.backgroundColor;
    gh.pressIn(button());
    expect(button().props.backgroundColor).not.toBe(idleColor);

    await vi.advanceTimersByTimeAsync(500);
    gh.release(button());
    await vi.advanceTimersByTimeAsync(0);
    expect(text("count")).toBe("Count: 10");
    expect(button().props.backgroundColor).toBe(idleColor);
  });

  it("adds, removes and reverses list items", () => {
    const items = () => fabric.findByTestID(ROOT, "items").children.map(textOf);
    expect(items()).toEqual(["Item 1", "Item 2", "Item 3"]);

    tap("add");
    tap("remove");
    tap("reverse");
    expect(items()).toEqual(["Item 4", "Item 3", "Item 2"]);

    tap("remove");
    tap("remove");
    tap("remove");
    expect(items()).toEqual(["Empty"]);
  });

  it("loads the first page behind a fallback, then refreshes in place", async () => {
    expect(text("loading")).toBe("Loading…");

    await vi.advanceTimersByTimeAsync(ASYNC_DELAY_MS);
    expect(text("page")).toBe("Page 1 loaded");

    tap("next-page");
    await vi.advanceTimersByTimeAsync(0);
    expect(text("page")).toBe("Page 1 loaded");
    expect(fabric.findByTestID(ROOT, "page").props.opacity).toBe(0.4);

    await vi.advanceTimersByTimeAsync(ASYNC_DELAY_MS);
    expect(text("page")).toBe("Page 2 loaded");
    expect(fabric.findByTestID(ROOT, "page").props.opacity).toBe(1);
  });
});

