import { createSignal, onCleanup, Show } from "solid-js";
import { scheduleOnUI } from "react-native-worklets";
import { Text, View } from "@vipierozan99/solid-native-core";
import {
  createUIMemo,
  createUIValue,
  Easing,
  interpolateColor,
  toJS,
  toUI,
  withSpring,
  withTiming,
} from "@vipierozan99/solid-native-animated";
import { Button, Row } from "./App";

declare function requestAnimationFrame(callback: (timestamp: number) => void): number;

/**
 * M3 core on device (docs/animated.md): a header whose height is a UI memo of a JS value
 * (`compact`, through `toUI`) and a UI value moved every frame on the UI thread, and a box
 * whose translateX and opacity follow the same value. Launch with `--es screen animated`.
 */
export function AnimatedDemo() {
  const [compact, setCompact] = createSignal(false);
  const [boxShown, setBoxShown] = createSignal(true);
  const [taps, setTaps] = createSignal(0);
  const compactUI = toUI(compact);
  const wave = createUIValue(0);
  const running = createUIValue(true);
  const slide = createUIValue(0);
  const [far, setFar] = createSignal(false);
  // A UI memo read back on JS: changes a few times per wave, not every frame.
  const level = toJS(
    createUIMemo(() => {
      "worklet";
      return Math.round(wave() / 50);
    }),
    0,
  );
  const height = createUIMemo(() => {
    "worklet";
    return compactUI() ? 56 : 56 + wave();
  });

  // Stands in for a gesture or scroll handler: the UI thread moves `wave` every frame.
  scheduleOnUI(() => {
    "worklet";
    const frame = (t: number) => {
      if (!running()) return;
      wave.set(100 + 100 * Math.sin((2 * Math.PI * t) / 2000));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  onCleanup(() => running.set(false));

  return (
    <View style={{ flex: 1, paddingTop: 48, backgroundColor: "white" }}>
      <Row>
        <Button testID="compact" label="Toggle compact" onPress={() => setCompact(!compact())} />
        <Button testID="box" label={boxShown() ? "Remove box" : "Add box"} onPress={() => setBoxShown(!boxShown())} />
        <Button
          testID="block"
          label="Block JS 3 s"
          onPress={() => {
            const end = performance.now() + 3000;
            while (performance.now() < end) {
              // Only the UI thread runs meanwhile.
            }
          }}
        />
        <Button testID="tap" label={`Taps: ${taps()}`} onPress={() => setTaps(taps() + 1)} />
        <Button
          testID="reset"
          label="Stop at 0"
          onPress={() => {
            // A JS write to a value the UI thread has been writing every frame.
            running.set(false);
            wave.set(0);
          }}
        />
        <Button
          testID="spring"
          label="Spring"
          onPress={() => {
            // Solid 2 reads keep the old value until the flush, so use the new one directly.
            const next = !far();
            setFar(next);
            slide.set(withSpring(next ? 250 : 0, { damping: 8 }));
          }}
        />
        <Button
          testID="timing"
          label="Timing"
          onPress={() => {
            // Solid 2 reads keep the old value until the flush, so use the new one directly.
            const next = !far();
            setFar(next);
            slide.set(withTiming(next ? 250 : 0, { duration: 600, easing: Easing.out(Easing.cubic) }));
          }}
        />
        <Text testID="level">Level: {level()}</Text>
      </Row>
      <View testID="header" style={{ height, backgroundColor: "#2b6cb0", justifyContent: "flex-end", padding: 8 }}>
        <Text style={{ color: "white", fontSize: 20 }}>{compact() ? "Compact" : "Tall"} header</Text>
      </View>
      <Show when={boxShown()}>
        <MovingBox wave={wave} />
      </Show>
      <View testID="slideBox" style={{ width: 60, height: 60, margin: 8, backgroundColor: "#38a169", transform: [{ translateX: slide }] }} />
    </View>
  );
}

function MovingBox(props: { wave: () => number }) {
  const wave = props.wave;
  const opacity = createUIMemo(() => {
    "worklet";
    return 0.3 + wave() / 285;
  });
  const color = createUIMemo(() => {
    "worklet";
    return interpolateColor(wave(), [0, 200], ["#e53e3e", "#3182ce"]);
  });
  return (
    <View
      testID="movingBox"
      style={{ width: 80, height: 80, margin: 8, backgroundColor: color, opacity, transform: [{ translateX: wave }] }}
    />
  );
}
