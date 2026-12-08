import { createSignal, OBSERVE } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@solid-native/testing";
import { Text, View } from "../src/index";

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

  it("warns about a color native can't read, once per value, at the component", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    function Card() {
      return (
        <View style={{ backgroundColor: "blu" }}>
          <Text style={{ color: "blu" }}>a</Text>
          <Text style={{ color: "red" }}>b</Text>
        </View>
      );
    }
    render(() => <Card />);
    const events = capture.stop().filter((e) => String(e.code) === "SN_INVALID_COLOR");
    expect(events).toHaveLength(1);
    expect(events[0]!.message).toBe(`[SN_INVALID_COLOR] backgroundColor: "blu" isn't a color; it's dropped, as if unset.`);
    expect(events[0]!.ownerPath).toContain("<Card>");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
