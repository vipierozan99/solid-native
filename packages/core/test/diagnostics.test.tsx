import { createSignal, flush, OBSERVE } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allowDiagnostics, fireEvent, render, screen } from "@vipierozan99/solid-native-testing";
import { Image, Pressable, Text, View } from "../src/index";

afterEach(() => vi.restoreAllMocks());

describe("diagnostics", () => {
  it("names a native view's prop binding by what it writes", () => {
    allowDiagnostics("REACTIVE_WRITE_IN_OWNED_SCOPE", "REACTIVITY_HALTED");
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
    allowDiagnostics("SN_INVALID_COLOR");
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

  it("warns about a handler that isn't a function, on a native view and on a Pressable", () => {
    allowDiagnostics("SN_HANDLER_NOT_FUNCTION");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    const save = async () => {};
    function Card() {
      return (
        <View onLayout={"later" as never}>
          <Pressable testID="save" onPress={save() as never}>
            <Text>Save</Text>
          </Pressable>
        </View>
      );
    }
    render(() => <Card />);
    // Pressed: the Promise isn't called (it threw "not a function" before).
    expect(() => fireEvent.press(screen.getByTestId("save"))).not.toThrow();
    const events = capture.stop().filter((e) => String(e.code) === "SN_HANDLER_NOT_FUNCTION");
    expect(events.map((e) => e.message)).toEqual([
      `[SN_HANDLER_NOT_FUNCTION] onLayout got "later", not a function, so nothing is called. Pass the function (onLayout={save}), not what calling it returns (onLayout={save()}).`,
      `[SN_HANDLER_NOT_FUNCTION] onPress got a Promise, not a function, so nothing is called. Pass the function (onPress={save}), not what calling it returns (onPress={save()}).`,
    ]);
    expect(events[1]!.ownerPath).toContain("<Card>");
  });

  it("warns about a style key React Native doesn't know, with the one it likely meant", () => {
    allowDiagnostics("SN_UNKNOWN_STYLE_KEY");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    render(() => <View style={{ backgroundColour: "red", "margin-top": 4 } as never} />);
    expect(capture.stop().map((e) => e.message)).toEqual([
      "[SN_UNKNOWN_STYLE_KEY] style.backgroundColour isn't a style React Native knows; it's dropped. Did you mean backgroundColor?",
      "[SN_UNKNOWN_STYLE_KEY] style.margin-top isn't a style React Native knows; it's dropped. Did you mean marginTop?",
    ]);
  });

  it("notes a style key changed from JS on each frame for a second (advisory)", () => {
    vi.useFakeTimers();
    try {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const [opacity, setOpacity] = createSignal(0);
      const [width, setWidth] = createSignal(0);
      render(() => <View style={{ opacity: opacity(), width: width() }} />);
      const capture = OBSERVE!.diagnostics.capture();
      for (let frame = 1; frame <= 59; frame++) {
        vi.advanceTimersByTime(16);
        setOpacity(frame / 100);
        // Now and then: not every frame.
        if (frame % 10 === 0) setWidth(frame);
        flush();
      }
      expect(capture.events).toEqual([]);
      vi.advanceTimersByTime(16);
      setOpacity(1);
      flush();
      const events = capture.stop();
      expect(events).toMatchObject([{ code: "SN_PROP_EVERY_FRAME", severity: "info" }]);
      expect(events[0]!.message).toContain("style.opacity of a RCTView changed from JS on each of 60 frames in a row");
      // Written in a flush, with no owner: it points at the view's component.
      expect(events[0]!.ownerPath).toContain("<View>");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("notes a Pressable whose touch area is under the minimum, hitSlop included (advisory)", () => {
    const capture = OBSERVE!.diagnostics.capture();
    function Toolbar() {
      return (
        <View>
          <Pressable testID="small" onPress={() => {}}>
            <Text>x</Text>
          </Pressable>
          <Pressable testID="slopped" hitSlop={10} onPress={() => {}}>
            <Text>y</Text>
          </Pressable>
        </View>
      );
    }
    render(() => <Toolbar />);
    fireEvent.layout(screen.getByTestId("small"), { width: 30, height: 30 });
    fireEvent.layout(screen.getByTestId("slopped"), { width: 30, height: 30 });
    fireEvent.press(screen.getByTestId("small"));
    fireEvent.press(screen.getByTestId("slopped"));
    const events = capture.stop().filter((e) => String(e.code) === "SN_SMALL_TOUCH_TARGET");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ severity: "info" });
    expect(events[0]!.message).toContain("A Pressable's touch area is 30×30 dp, under the 48 dp minimum");
    expect(events[0]!.ownerPath).toContain("<Toolbar>");
  });

  it("warns about an Image from a URI laid out with no size", () => {
    allowDiagnostics("SN_IMAGE_NO_SIZE");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = OBSERVE!.diagnostics.capture();
    function Avatar() {
      return (
        <View>
          <Image testID="bare" source={{ uri: "https://example.com/a.png" }} />
          <Image testID="sized" source={{ uri: "https://example.com/b.png" }} style={{ width: 40, height: 40 }} />
        </View>
      );
    }
    render(() => <Avatar />);
    fireEvent.layout(screen.getByTestId("bare"), { width: 0, height: 0 });
    fireEvent.layout(screen.getByTestId("sized"), { width: 40, height: 40 });
    const events = capture.stop().filter((e) => String(e.code) === "SN_IMAGE_NO_SIZE");
    expect(events.map((e) => e.message)).toEqual([
      `[SN_IMAGE_NO_SIZE] An Image from "https://example.com/a.png" is laid out at 0×0: it doesn't show. An image from a URI has no size of its own: give it a width and a height (or a width and an aspectRatio) in its style, or in its source.`,
    ]);
    expect(events[0]!.ownerPath).toContain("<Avatar>");
  });
});
