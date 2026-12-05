import { createSignal, For, onCleanup, Show } from "solid-js";
import { devErrors, subscribeDevErrors, type DevError } from "@solid-native/renderer";
import { Pressable } from "./pressable";
import { ScrollView, Text, View } from "./index";

/**
 * The dev error overlay (docs/dx.md), drawn over the app in debug builds: compile errors from
 * Metro, uncaught errors, and render errors the renderer's dev boundaries caught. It clears
 * itself when the next edit is applied; Dismiss hides it until the next error, Reload reloads
 * the bundle. Registered by `@solid-native/core` with `setDevOverlay`; never in release.
 */
export function DevOverlay() {
  const [errors, setErrors] = createSignal<readonly DevError[]>(devErrors());
  // How many errors were showing when Dismiss was pressed: a new one shows the overlay again.
  const [dismissedAt, setDismissedAt] = createSignal(0);
  const [index, setIndex] = createSignal(0);
  onCleanup(
    subscribeDevErrors((next) => {
      setErrors(next);
      if (next.length === 0) setDismissedAt(0);
      setIndex(Math.max(0, next.length - 1));
    }),
  );
  const shown = () => errors().length > dismissedAt();
  const current = () => errors()[Math.min(index(), errors().length - 1)];

  return (
    <Show when={shown()}>
      <View testID="devOverlay" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#1a202c", paddingTop: 48 }}>
        <View style={{ paddingHorizontal: 16, paddingBottom: 12, backgroundColor: KIND_COLOR[current()?.kind ?? "runtime"] }}>
          <Text style={{ color: "white", fontSize: 13, fontWeight: "700", marginTop: 12 }}>
            {KIND_TITLE[current()?.kind ?? "runtime"]}
            {errors().length > 1 ? `  (${index() + 1} of ${errors().length})` : ""}
          </Text>
          <Text testID="devOverlayMessage" style={{ color: "white", fontSize: 16, fontWeight: "600", marginTop: 6 }}>
            {firstLine(current()?.message ?? "")}
          </Text>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
          <Text style={{ color: "#e2e8f0", fontSize: 12, fontFamily: "monospace" }}>{rest(current()?.message ?? "")}</Text>
          <Show when={current()?.stack}>
            <Text style={{ color: "#a0aec0", fontSize: 12, fontWeight: "700", marginTop: 16, marginBottom: 4 }}>Stack</Text>
            <Text style={{ color: "#a0aec0", fontSize: 11, fontFamily: "monospace" }}>{current()?.stack}</Text>
          </Show>
          <Text style={{ color: "#718096", fontSize: 12, marginTop: 24 }}>
            Fix the code and save: the overlay closes and the app renders again.
          </Text>
        </ScrollView>
        <View style={{ flexDirection: "row", padding: 12, paddingBottom: 32, backgroundColor: "#2d3748" }}>
          <Show when={errors().length > 1}>
            <OverlayButton label="‹" onPress={() => setIndex((i) => (i + errors().length - 1) % errors().length)} />
            <OverlayButton label="›" onPress={() => setIndex((i) => (i + 1) % errors().length)} />
          </Show>
          <View style={{ flex: 1 }} />
          <OverlayButton testID="devOverlayDismiss" label="Dismiss" onPress={() => setDismissedAt(errors().length)} />
          <OverlayButton testID="devOverlayReload" label="Reload" onPress={reload} />
        </View>
      </View>
    </Show>
  );
}

function OverlayButton(props: { label: string; testID?: string; onPress: () => void }) {
  return (
    <Pressable
      testID={props.testID}
      onPress={props.onPress}
      style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 10, marginLeft: 8, borderRadius: 8, backgroundColor: pressed ? "#4a5568" : "#3c4657" })}
    >
      <Text style={{ color: "white", fontSize: 15, fontWeight: "600" }}>{props.label}</Text>
    </Pressable>
  );
}

const KIND_TITLE: Record<DevError["kind"], string> = {
  compile: "Compile error",
  runtime: "Uncaught error",
  render: "Render error",
};
const KIND_COLOR: Record<DevError["kind"], string> = {
  compile: "#9b2c2c",
  runtime: "#c53030",
  render: "#c05621",
};

const firstLine = (message: string) => message.split("\n")[0]!;
const rest = (message: string) => message.split("\n").slice(1).join("\n").trim();

function reload() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require("react-native/Libraries/Utilities/DevSettings").default as { reload(reason?: string): void }).reload("Dev overlay");
}
