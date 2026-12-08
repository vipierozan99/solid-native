import { createSignal } from "solid-js";
import { ScrollView, Text } from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, Easing, interpolateColor, withRepeat, withTiming } from "@vipierozan99/solid-native-animated";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  Text as SkiaText,
  interpolatePaths,
  matchFont,
  vec,
} from "@vipierozan99/solid-native-skia";
import { Button, Row, styles } from "./App";

// Two paths with the same verbs, for the morph: a square and a diamond.
const SQUARE = Skia.Path.MakeFromSVGString("M20 20 L80 20 L80 80 L20 80 Z")!;
const DIAMOND = Skia.Path.MakeFromSVGString("M50 5 L95 50 L50 95 L5 50 Z")!;

/**
 * Skia (@vipierozan99/solid-native-skia, docs/skia.md): shapes, a gradient, a blur and a shadow, text, a
 * color that JS changes (a new recording), and a dot orbiting and a shape morphing on the UI
 * thread from one UI value, which keep moving while JS is blocked.
 *
 * Launch with `--es screen skia`.
 */
export function SkiaDemo() {
  const [warm, setWarm] = createSignal(false);
  // "System" (matchFont's default, as react-native-skia's) matches no family on Android.
  const font = matchFont({ fontFamily: "sans-serif", fontSize: 32, fontWeight: "bold" });
  const t = createUIValue(0);
  const spin = () => t.set(withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1));
  const stop = () => t.set(0);
  const block = () =>
    setTimeout(() => {
      const end = performance.now() + 2000;
      while (performance.now() < end) {
        // Busy: no JS runs, so only the UI thread can move the dot.
      }
    }, 300);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 96, gap: 16 }}>
      <Text style={styles.title}>Skia</Text>

      <Text style={styles.muted}>A rounded rect with a gradient, green to purple, and a blue circle</Text>
      <Canvas testID="skia-shapes" style={{ width: 200, height: 100 }}>
        <RoundedRect x={0} y={0} width={120} height={100} r={16}>
          <LinearGradient start={vec(0, 0)} end={vec(120, 0)} colors={["#38a169", "#805ad5"]} />
        </RoundedRect>
        <Circle cx={160} cy={50} r={40} color="#3182ce" />
      </Canvas>

      <Text style={styles.muted}>A blurred red circle, and a yellow square with a hard shadow</Text>
      <Canvas testID="skia-effects" style={{ width: 200, height: 100 }}>
        <Circle cx={50} cy={50} r={30} color="#e53e3e">
          <Blur blur={6} />
        </Circle>
        <Rect x={120} y={20} width={50} height={50} color="#ecc94b">
          <Shadow dx={10} dy={10} blur={0} color="#2d3748" />
        </Rect>
      </Canvas>

      <Text style={styles.muted}>Text, in a system font</Text>
      <Canvas testID="skia-text" style={{ width: 200, height: 50 }}>
        <SkiaText x={4} y={38} text="Skia" font={font} color="#2d3748" />
      </Canvas>

      <Text style={styles.muted}>A color from a JS signal: each change records the drawing again</Text>
      <Canvas testID="skia-toggle" style={{ width: 100, height: 60 }}>
        <Rect x={0} y={0} width={100} height={60} color={warm() ? "#dd6b20" : "#2b6cb0"} />
      </Canvas>
      <Row>
        <Button testID="skia-warm" label={warm() ? "cool" : "warm"} onPress={() => setWarm(!warm())} />
      </Row>

      <Text style={styles.muted}>A dot orbiting and a square turning into a diamond, from one UI value</Text>
      <Row>
        <Canvas testID="skia-orbit" style={{ width: 200, height: 100 }}>
          <Group>
            <Circle
              cx={createUIMemo(() => 100 + 70 * Math.cos(2 * Math.PI * t()))}
              cy={createUIMemo(() => 50 + 30 * Math.sin(2 * Math.PI * t()))}
              r={12}
              color={createUIMemo(() => interpolateColor(t(), [0, 0.5, 1], ["#e53e3e", "#805ad5", "#e53e3e"]))}
            />
          </Group>
        </Canvas>
        <Canvas testID="skia-morph" style={{ width: 100, height: 100 }}>
          <Path
            path={createUIMemo(() => interpolatePaths(Math.abs(1 - 2 * t()), [0, 1], [SQUARE, DIAMOND]))}
            color="#38a169"
          />
        </Canvas>
      </Row>
      <Row>
        <Button testID="skia-spin" label="spin" onPress={spin} />
        <Button testID="skia-stop" label="stop" onPress={stop} />
        <Button testID="skia-block" label="block JS 2 s" onPress={block} />
      </Row>
    </ScrollView>
  );
}
