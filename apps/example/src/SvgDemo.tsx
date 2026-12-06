import { createSignal } from "solid-js";
import { ScrollView, Text, View } from "@solid-native/core";
import { createUIMemo, createUIValue, withTiming } from "@solid-native/animated";
import { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop, Svg, Text as SvgText, TSpan } from "@solid-native/svg";
import { Button, Row, styles } from "./App";

const RING = 2 * Math.PI * 40;

/**
 * SVG (docs/svg.md): shapes, a gradient and text from @solid-native/svg on react-native-svg's
 * native views, and a ring whose stroke offset is a UI value, so it fills on the UI thread.
 * Launch with `--es screen svg`.
 */
export function SvgDemo() {
  const progress = createUIValue(0.25);
  const [target, setTarget] = createSignal(0.25);
  const [star, setStar] = createSignal(false);
  const go = (to: number) => {
    setTarget(to);
    progress.set(withTiming(to, { duration: 400 }));
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      <Text style={styles.title}>SVG</Text>

      <Text style={styles.muted}>Shapes: a red square, a blue circle, a path and a polygon</Text>
      <View testID="svg-shapes" style={{ width: 200, height: 100 }}>
        <Svg width={200} height={100} viewBox="0 0 200 100">
          <Rect x={0} y={0} width={100} height={100} fill="#e53e3e" />
          <Circle cx={150} cy={50} r={50} fill="#3182ce" />
          <Path d="M10 90 L50 10 L90 90" stroke="white" strokeWidth={6} fill="none" strokeLinejoin="round" />
          <Polygon points="150,15 160,40 140,40" fill={star() ? "#ecc94b" : "white"} />
        </Svg>
      </View>
      <Row>
        <Button testID="svg-star" label={star() ? "white" : "yellow"} onPress={() => setStar(!star())} />
      </Row>

      <Text style={styles.muted}>A linear gradient, green to purple</Text>
      <View testID="svg-gradient" style={{ width: 200, height: 40 }}>
        <Svg width={200} height={40}>
          <Defs>
            <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
              <Stop offset={0} stopColor="#38a169" />
              <Stop offset={1} stopColor="#805ad5" />
            </LinearGradient>
          </Defs>
          <Rect width={200} height={40} fill="url(#fade)" />
        </Svg>
      </View>

      <Text style={styles.muted}>Text, with a span</Text>
      <Svg testID="svg-text" width={240} height={50}>
        <SvgText x={4} y={36} fontSize={32} fontWeight="bold" fill="#2d3748">
          Solid <TSpan fill="#dd6b20">SVG</TSpan>
        </SvgText>
      </Svg>

      <Text style={styles.muted}>A ring that fills on the UI thread (strokeDashoffset is a UI value)</Text>
      <View testID="svg-ring" style={{ width: 100, height: 100 }}>
        <Svg width={100} height={100} viewBox="0 0 100 100">
          <G rotation={-90} origin="50, 50">
            <Circle cx={50} cy={50} r={40} stroke="#e2e8f0" strokeWidth={12} fill="none" />
            <Circle
              cx={50}
              cy={50}
              r={40}
              stroke="#2b6cb0"
              strokeWidth={12}
              fill="none"
              strokeDasharray={[RING, RING]}
              strokeDashoffset={createUIMemo(() => RING * (1 - progress()))}
            />
          </G>
        </Svg>
      </View>
      <Text testID="svg-target" style={styles.muted}>{`target ${Math.round(target() * 100)}%`}</Text>
      <Row>
        <Button testID="svg-empty" label="0%" onPress={() => go(0)} />
        <Button testID="svg-half" label="50%" onPress={() => go(0.5)} />
        <Button testID="svg-full" label="100%" onPress={() => go(1)} />
      </Row>
    </ScrollView>
  );
}
