import { createSignal } from "solid-js";
import { describe, expect, it } from "vitest";
import { Text, View } from "@vipierozan99/solid-native-core";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import { createUIValue } from "@vipierozan99/solid-native-animated";
import { fireEvent, getUIThread, render, screen } from "@vipierozan99/solid-native-testing";

describe("fireEvent.pan", () => {
  it("drags the pan around the element: JS callbacks, in order, with translation and velocity", () => {
    const log: unknown[] = [];
    function Row() {
      const [dx, setDx] = createSignal(0);
      const pan = createPanGesture({
        onActivate: () => log.push("activate"),
        onUpdate: (e) => setDx(e.translationX),
        onDeactivate: (e) => log.push(["deactivate", e.translationX, e.velocityX]),
        onFinalize: () => log.push("finalize"),
      });
      return (
        <GestureDetector gesture={pan}>
          <View testID="row">
            <Text testID="dx">{String(dx())}</Text>
          </View>
        </GestureDetector>
      );
    }
    render(() => <Row />);
    fireEvent.pan(screen.getByTestId("dx"), { x: -120 });
    expect(screen.getByTestId("dx").text).toBe("-120");
    expect(log).toEqual(["activate", ["deactivate", -120, -1200], "finalize"]);

    log.length = 0;
    fireEvent.pan(screen.getByTestId("row"), { x: 30 }, { velocity: { x: 0 } });
    expect(log).toEqual(["activate", ["deactivate", 30, 0], "finalize"]);
  });

  it("runs worklet callbacks on the test's UI thread", () => {
    function Card() {
      const x = createUIValue(0);
      const pan = createPanGesture({
        onUpdate: (e) => {
          "worklet";
          x.set(e.translationX);
        },
      });
      return (
        <GestureDetector gesture={pan}>
          <View testID="card" style={{ transform: [{ translateX: x }] }} />
        </GestureDetector>
      );
    }
    render(() => <Card />);
    fireEvent.pan(screen.getByTestId("card"), { x: 80 });
    const card = screen.getByTestId("card").tag;
    const last = getUIThread()!.applied.flatMap((batch) => batch.updates).filter((u) => u.tag === card).at(-1);
    expect(last?.props).toEqual({ transform: [{ translateX: 80 }] });
  });

  it("says when there's no pan to drag", () => {
    render(() => <View testID="plain" />);
    expect(() => fireEvent.pan(screen.getByTestId("plain"), { y: 10 })).toThrow("fireEvent.pan: no PanGestureHandler at or around the RCTView");
  });
});
