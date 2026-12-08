import { createSignal, For, onCleanup } from "solid-js";
import { ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import {
  createUIMemo,
  createUIValue,
  Easing,
  interpolateColor,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type EasingFunction,
  type SpringConfig,
} from "@vipierozan99/solid-native-animated";
import { Button, Row, Section, styles, useScreenTop } from "./App";

/** How far the dots travel, dp. */
const TRACK = 230;
const DOT = 18;

const EASINGS: [string, EasingFunction][] = [
  ["linear", Easing.linear],
  ["quad in-out", Easing.inOut(Easing.quad)],
  ["cubic out", Easing.out(Easing.cubic)],
  ["sin in-out", Easing.inOut(Easing.sin)],
  ["exp in", Easing.in(Easing.exp)],
  ["circle out", Easing.out(Easing.circle)],
  ["ease", Easing.ease],
  ["back (bezier)", Easing.bezier(0.68, -0.6, 0.32, 1.6)],
];

const SPRINGS: [string, SpringConfig][] = [
  ["default", {}],
  ["gentle", { stiffness: 120, damping: 14 }],
  ["wobbly", { stiffness: 180, damping: 6 }],
  ["stiff", { stiffness: 400, damping: 30 }],
  ["slow", { stiffness: 40, damping: 10 }],
  ["heavy", { mass: 3, stiffness: 120, damping: 12 }],
];

const COLORS = ["#e53e3e", "#d69e2e", "#38a169", "#3182ce", "#805ad5"];

/**
 * Every animation kind side by side, each looping on the UI thread from the moment the screen
 * opens: easing curves on one timing, spring presets, and colors (a `withTiming` through
 * colors, and an `interpolateColor` memo). The JS tick counter stops while "Block JS 3 s"
 * runs; nothing else does. Launch with `--es screen gallery`.
 */
export function GalleryDemo() {
  const top = useScreenTop();
  const [ticks, setTicks] = createSignal(0);
  const timer = setInterval(() => setTicks(ticks() + 1), 100);
  onCleanup(() => clearInterval(timer));

  const easings = EASINGS.map(([name, easing]) => {
    const x = createUIValue(0);
    // There in 1.2 s, a pause, back, a pause.
    x.set(
      withRepeat(
        withSequence(
          withTiming(TRACK, { duration: 1200, easing }),
          withDelay(400, withTiming(0, { duration: 1200, easing })),
          withDelay(400, withTiming(0, { duration: 0 })),
        ),
        0,
      ),
    );
    return { name, x };
  });

  const springs = SPRINGS.map(([name, config]) => {
    const x = createUIValue(0);
    x.set(withRepeat(withSequence(withSpring(TRACK, config), withDelay(500, withSpring(0, config)), withDelay(500, withTiming(0, { duration: 0 }))), 0));
    return { name, x };
  });

  // Colors: a box stepping through them, and a bar whose color follows its width.
  const color = createUIValue(COLORS[0]!);
  color.set(withRepeat(withSequence(...COLORS.slice(1).concat(COLORS[0]!).map((c) => withTiming(c, { duration: 700, easing: Easing.linear }))), 0));
  const fill = createUIValue(0);
  fill.set(withRepeat(withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.sin) }), 0, true));
  const fillColor = createUIMemo(() => interpolateColor(fill(), [0, 0.5, 1], ["#e53e3e", "#d69e2e", "#38a169"]));
  const fillWidth = createUIMemo(() => 20 + fill() * (TRACK + 70));

  const track = (label: string, x: () => number, tint: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", height: 30 }}>
      <Text style={{ width: 100, fontSize: 13, color: "#4a5568" }}>{label}</Text>
      <View style={{ width: TRACK + DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: "#edf2f7" }}>
        <View style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: tint, transform: [{ translateX: x }] }} />
      </View>
    </View>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 80 }}>
      <Text style={styles.title}>Animation gallery</Text>
      <Row>
        <Button
          testID="block"
          label="Block JS 3 s"
          onPress={() => {
            const end = performance.now() + 3000;
            while (performance.now() < end) {
              // Everything below runs on the UI thread.
            }
          }}
        />
        <Text testID="ticks" style={[styles.muted, { alignSelf: "center" }]}>
          JS ticks: {ticks()}
        </Text>
      </Row>
      <Section title="Easing: withTiming, 1.2 s each way">
        <For each={easings}>{(e) => track(e.name, e.x, "#3182ce")}</For>
      </Section>
      <Section title="Springs: withSpring presets">
        <For each={springs}>{(s) => track(s.name, s.x, "#dd6b20")}</For>
      </Section>
      <Section title="Colors: withTiming through colors, interpolateColor">
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
          <View testID="colorBox" style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: color }} />
          <Text style={{ marginLeft: 16, fontSize: 22, fontWeight: "700", color }}>Same value, as text color</Text>
        </View>
        <View style={{ height: 20, borderRadius: 10, width: fillWidth, backgroundColor: fillColor }} />
      </Section>
    </ScrollView>
  );
}
