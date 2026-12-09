import { createSignal, onCleanup, onSettled } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { Image, List, Pressable, ScrollView, Text, TextInput, View } from "@vipierozan99/solid-native-core";

/**
 * The dev diagnostics' mistakes, one per scenario, for the device checks (apps/example/e2e/
 * diagnostics.e2e.ts, docs/diagnostics.md): `--es screen diagnostics --es scenario <name>`.
 * `ok` has each one done right, and raises none. Not in the playground's menu: opening it warns.
 */
export function DiagnosticsDemo(props: { scenario?: string }) {
  const scenario = props.scenario ?? "ok";
  const make = SCENARIOS[scenario];
  return (
    <View testID="diagnostics" style={{ flex: 1, backgroundColor: "white", paddingTop: 48, paddingHorizontal: 16 }}>
      <Text style={{ fontSize: 18, fontWeight: "600", marginBottom: 12 }}>Diagnostics: {scenario}</Text>
      {make ? make() : <Text>No scenario "{scenario}": {Object.keys(SCENARIOS).join(", ")}.</Text>}
    </View>
  );
}

const rows = Array.from({ length: 200 }, (_, i) => i);

function Row(props: { n: number }) {
  return (
    <View style={{ height: 48, justifyContent: "center", borderBottomWidth: 1, borderColor: "#e2e8f0" }}>
      <Text>Row {props.n}</Text>
    </View>
  );
}

/** Its opacity set from JS on every frame for 90 frames, as a signal-driven animation would. */
function JsAnimated() {
  const [opacity, setOpacity] = createSignal(1);
  let frame = 0;
  let handle = 0;
  const step = () => {
    setOpacity(0.5 + 0.5 * Math.cos(frame / 10));
    if (++frame < 90) handle = requestAnimationFrame(step);
  };
  onSettled(() => {
    handle = requestAnimationFrame(step);
  });
  onCleanup(() => cancelAnimationFrame(handle));
  return <View testID="animated" style={{ width: 80, height: 80, backgroundColor: "#3182ce", opacity: opacity() }} />;
}

/** Reads its prop in the body, where nothing tracks it (Solid's STRICT_READ_UNTRACKED). */
function Label(props: { text: string }) {
  const text = props.text;
  return <Text testID="label">{text}</Text>;
}

function Untracked() {
  const [text] = createSignal("read once");
  return <Label text={text()} />;
}

const SCENARIOS: Record<string, () => JSX.Element> = {
  color: () => <View testID="target" style={{ width: 80, height: 80, backgroundColor: "blu" }} />,
  "style-key": () => <View testID="target" style={{ width: 80, height: 80, backgroundColour: "red" } as object} />,
  handler: () => (
    <Pressable testID="target" onPress={"save" as unknown as () => void} style={{ padding: 16, backgroundColor: "#edf2f7" }}>
      <Text>Press</Text>
    </Pressable>
  ),
  "touch-target": () => (
    <Pressable testID="target" onPress={() => {}} style={{ width: 24, height: 24, backgroundColor: "#3182ce" }} />
  ),
  image: () => <Image testID="target" source={{ uri: "https://example.invalid/a.png" }} />,
  list: () => (
    <ScrollView testID="scroll" style={{ flex: 1 }}>
      <Text>Above the list</Text>
      <List testID="target" each={rows} itemHeight={48}>
        {(n) => <Row n={n()} />}
      </List>
    </ScrollView>
  ),
  // RN's controlled input: here native owns the text, and `value` is ignored.
  "text-input-value": () => <TextInput testID="target" {...({ value: "typed" } as object)} style={{ height: 48, backgroundColor: "#edf2f7" }} />,
  "every-frame": () => <JsAnimated />,
  untracked: () => <Untracked />,
  ok: () => (
    <View style={{ flex: 1, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ width: 48, height: 48, backgroundColor: "rgba(49, 130, 206, 0.5)" }} />
        <View style={{ width: 48, height: 48, backgroundColor: "rebeccapurple", marginTop: 0 }} />
        <Pressable testID="target" onPress={() => {}} style={{ width: 48, height: 48, backgroundColor: "#3182ce" }} />
        <Pressable testID="slop" onPress={() => {}} hitSlop={12} style={{ width: 24, height: 24, backgroundColor: "#2f855a" }} />
        <Image source={{ uri: "https://example.invalid/a.png" }} style={{ width: 48, height: 48 }} />
      </View>
      <List testID="list" style={{ flex: 1 }} each={rows} itemHeight={48}>
        {(n) => <Row n={n()} />}
      </List>
    </View>
  ),
};
