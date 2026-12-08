import { createSignal } from "solid-js";
import { ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, interpolateColor, withTiming } from "@vipierozan99/solid-native-animated";
import {
  Circle,
  Defs,
  FeDropShadow,
  FeGaussianBlur,
  Filter,
  G,
  Image as SvgImage,
  LinearGradient,
  Marker,
  Path,
  Pattern,
  Polygon,
  Rect,
  Stop,
  Svg,
  SvgUri,
  SvgXml,
  Symbol,
  Text as SvgText,
  TextPath,
  TSpan,
  Use,
} from "@vipierozan99/solid-native-svg";
import { Button, Row, styles } from "./App";

const RING = 2 * Math.PI * 40;

/** A star icon as markup, for SvgXml. */
const STAR = `<svg viewBox="0 0 24 24"><path fill="#805ad5" d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z"/></svg>`;
/** A green square as a data URI, for SvgUri. */
const SQUARE = `data:image/svg+xml;utf8,${encodeURIComponent('<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#38a169"/></svg>')}`;

/**
 * SVG (docs/svg.md): shapes, a gradient and text from @vipierozan99/solid-native-svg on react-native-svg's
 * native views, and a ring whose stroke offset is a UI value, so it fills on the UI thread.
 * Launch with `--es screen svg`.
 */
export function SvgDemo() {
  const progress = createUIValue(0.25);
  const [target, setTarget] = createSignal(0.25);
  const [star, setStar] = createSignal(false);
  const [taps, setTaps] = createSignal(0);
  const go = (to: number) => {
    setTarget(to);
    progress.set(withTiming(to, { duration: 400 }));
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 96, gap: 16 }}>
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

      <Text style={styles.muted}>The same value moves a dot, changes its color, and turns a square (cx, fill, rotation)</Text>
      <Row>
        <Svg testID="svg-motion" width={200} height={60}>
          <Circle
            cx={createUIMemo(() => 30 + 140 * progress())}
            cy={30}
            r={20}
            fill={createUIMemo(() => interpolateColor(progress(), [0, 1], ["#38a169", "#805ad5"]))}
          />
        </Svg>
        <Svg testID="svg-spin" width={60} height={60}>
          <G rotation={createUIMemo(() => 45 * progress())} origin="30, 30">
            <Rect x={10} y={10} width={40} height={40} fill="#dd6b20" />
          </G>
        </Svg>
      </Row>

      <Text style={styles.muted}>Tap the circle (not the square around it)</Text>
      <Svg testID="svg-tap" width={100} height={100}>
        <Rect width={100} height={100} fill="#e2e8f0" />
        <Circle testID="svg-tap-circle" cx={50} cy={50} r={30} fill={taps() % 2 ? "#dd6b20" : "#2b6cb0"} onPress={() => setTaps(taps() + 1)} />
      </Svg>
      <Text testID="svg-taps" style={styles.muted}>{`taps ${taps()}`}</Text>

      <Text style={styles.muted}>A pattern, a marker, a symbol used twice</Text>
      <Svg testID="svg-defs" width={300} height={60}>
        <Defs>
          <Pattern id="stripes" width={8} height={8} patternUnits="userSpaceOnUse">
            <Rect width={4} height={8} fill="#2b6cb0" />
          </Pattern>
          <Marker id="arrow" viewBox="0 0 10 10" refX={5} refY={5} markerWidth={6} markerHeight={6} orient="auto">
            <Path d="M0 0 L10 5 L0 10z" fill="#e53e3e" />
          </Marker>
          <Symbol id="dot" viewBox="0 0 10 10">
            <Circle cx={5} cy={5} r={5} fill="#38a169" />
          </Symbol>
        </Defs>
        <Rect testID="svg-pattern" width={60} height={60} fill="url(#stripes)" />
        <Path d="M80 30 L170 30" stroke="#2d3748" strokeWidth={3} markerEnd="url(#arrow)" />
        <Use href="#dot" x={200} y={10} width={40} height={40} />
        <Use href="#dot" x={250} y={10} width={40} height={40} />
      </Svg>

      <Text style={styles.muted}>Filters: a blur, a drop shadow</Text>
      <Svg testID="svg-filters" width={300} height={100}>
        <Defs>
          <Filter id="blur">
            <FeGaussianBlur stdDeviation={6} />
          </Filter>
          <Filter id="shadow" x="-50%" y="-50%" width="200%" height="200%">
            <FeDropShadow dx={8} dy={8} stdDeviation={2} floodColor="#2d3748" floodOpacity={1} />
          </Filter>
        </Defs>
        <Rect x={20} y={20} width={60} height={60} fill="#e53e3e" filter="url(#blur)" />
        <Rect x={160} y={10} width={60} height={60} fill="#ecc94b" filter="url(#shadow)" />
      </Svg>

      <Text style={styles.muted}>An image, text on a path</Text>
      <Svg testID="svg-image" width={300} height={80}>
        <SvgImage href={require("./assets/orange.png")} x={0} y={0} width={60} height={60} />
        <Defs>
          <Path id="curve" d="M80 60 Q170 0 260 60" />
        </Defs>
        <SvgText fontSize={18} fill="#2d3748">
          <TextPath href="#curve">Along a curve</TextPath>
        </SvgText>
      </Svg>

      <Text style={styles.muted}>Markup: SvgXml (purple star) and SvgUri (green square)</Text>
      <View style={{ flexDirection: "row", gap: 16 }}>
        <SvgXml testID="svg-xml" xml={STAR} width={60} height={60} />
        <SvgUri testID="svg-uri" uri={SQUARE} width={60} height={60} />
      </View>
    </ScrollView>
  );
}
