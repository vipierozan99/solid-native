import { createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@solid-native/testing";
import { View } from "../src/index";

afterEach(() => vi.restoreAllMocks());

describe("diagnostics", () => {
  it("names a native view's prop binding by what it writes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [, setCount] = createSignal(0);
    expect(() =>
      render(() => (
        <View
          style={(() => {
            setCount(1);
            return { opacity: 1 };
          })()}
        />
      )),
    ).toThrow("(in RCTView.style)");
  });
});
