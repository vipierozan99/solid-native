import { For } from "solid-js";
import { Text, View } from "@vipierozan99/solid-native-core";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import {
  createUIMemo,
  createUIValue,
  Easing,
  toJS,
  withDecay,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "@vipierozan99/solid-native-animated";
import { Button, Row, Section, styles, useScreenTop } from "./App";

const linear = Easing.linear;

/**
 * Animations composed on the UI thread (docs/animated.md): loading indicators built from
 * `withRepeat`, `withSequence` and `withDelay`, and a card flung with `withDecay` that slows down
 * by itself and stops at the edges. Started once from JS; "Block JS 3 s" doesn't stop them.
 * Launch with `--es screen motion`.
 */
export function MotionDemo() {
  const top = useScreenTop();
  // Pulse: grows and fades, then back, until the screen goes.
  const pulse = createUIValue(0);
  pulse.set(withRepeat(withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) }), 0, true));
  const pulseScale = createUIMemo(() => 0.7 + 0.3 * pulse());
  const pulseOpacity = createUIMemo(() => 1 - 0.6 * pulse());

  // Spinner: a quarter-open ring, a turn per 900 ms.
  const angle = createUIValue(0);
  angle.set(withRepeat(withTiming(360, { duration: 900, easing: linear }), 0));
  const spin = createUIMemo(() => `${angle()}deg`);

  // Dots: the same up-and-down, each started 140 ms after the last.
  const dots = [0, 1, 2].map((i) => {
    const y = createUIValue(0);
    const hop = withSequence(
      withTiming(-14, { duration: 280, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 280, easing: Easing.in(Easing.quad) }),
      withTiming(0, { duration: 280 }),
    );
    y.set(withDelay(i * 140, withRepeat(hop, 0)));
    return y;
  });

  // Fling: drag and let go; it keeps the release velocity and slows down, stopping at the edges.
  const x = createUIValue(0);
  const y = createUIValue(0);
  const fromX = createUIValue(0);
  const fromY = createUIValue(0);
  const BOUND_X = 130;
  const BOUND_Y = 110;
  const fling = createPanGesture({
    onActivate: () => {
      "worklet";
      // Catch it mid-flight: setting the value cancels the decay.
      fromX.set(x());
      fromY.set(y());
      x.set(x());
      y.set(y());
    },
    onUpdate: (event) => {
      "worklet";
      x.set(Math.min(BOUND_X, Math.max(-BOUND_X, fromX() + event.translationX)));
      y.set(Math.min(BOUND_Y, Math.max(-BOUND_Y, fromY() + event.translationY)));
    },
    onDeactivate: (event) => {
      "worklet";
      x.set(withDecay({ velocity: event.velocityX, clamp: [-BOUND_X, BOUND_X] }));
      y.set(withDecay({ velocity: event.velocityY, clamp: [-BOUND_Y, BOUND_Y] }));
    },
  });
  const where = toJS(
    createUIMemo(() => `${Math.round(x())}, ${Math.round(y())}`),
    "0, 0",
  );

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9", paddingTop: top, paddingHorizontal: 16 }}>
      <Text style={styles.title}>Motion</Text>
      <Section title="Loaders: withRepeat, withSequence, withDelay">
        <View style={{ flexDirection: "row", justifyContent: "space-around", alignItems: "center", height: 80, backgroundColor: "white", borderRadius: 12 }}>
          <View
            testID="pulse"
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "#3182ce", opacity: pulseOpacity, transform: [{ scale: pulseScale }] }}
          />
          <View
            testID="spinner"
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              borderWidth: 4,
              borderColor: "#e2e8f0",
              borderTopColor: "#805ad5",
              transform: [{ rotate: spin }],
            }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", height: 40 }}>
            <For each={dots}>
              {(dot) => (
                <View style={{ width: 12, height: 12, borderRadius: 6, marginHorizontal: 4, backgroundColor: "#dd6b20", transform: [{ translateY: dot }] }} />
              )}
            </For>
          </View>
        </View>
      </Section>
      <Section title="Fling: withDecay, clamped to the box">
        <View style={{ height: 300, backgroundColor: "white", borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          <GestureDetector gesture={fling}>
            <View
              testID="flingCard"
              style={{
                width: 72,
                height: 72,
                borderRadius: 14,
                backgroundColor: "#38a169",
                transform: [{ translateX: x }, { translateY: y }],
              }}
            />
          </GestureDetector>
        </View>
        <Text testID="flingAt" style={[styles.muted, { marginTop: 6 }]}>
          At {where()} (toJS)
        </Text>
      </Section>
      <Row>
        <Button
          testID="center"
          label="Center"
          onPress={() => {
            x.set(withSpring(0));
            y.set(withSpring(0));
          }}
        />
        <Button
          testID="block"
          label="Block JS 3 s"
          onPress={() => {
            const end = performance.now() + 3000;
            while (performance.now() < end) {
              // The loaders and the fling run on the UI thread.
            }
          }}
        />
      </Row>
    </View>
  );
}
