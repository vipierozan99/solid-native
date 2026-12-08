import { For } from "solid-js";
import { PlatformColor, ScrollView, StyleSheet, Text, View } from "@vipierozan99/solid-native-core";

/** Each style RN converts in JS before native (docs/styling.md), as RN's docs write it. */
const CASES: { label: string; style: Record<string, unknown> }[] = [
  { label: "boxShadow string", style: { boxShadow: "4px 4px 6px rgba(0,0,0,0.5)" } },
  { label: "boxShadow objects", style: { boxShadow: [{ offsetX: 4, offsetY: 4, blurRadius: 6, color: "rgba(0,0,0,0.5)" }] } },
  { label: "filter blur(3px)", style: { filter: "blur(3px)" } },
  { label: "filter objects grayscale", style: { filter: [{ grayscale: 1 }] } },
  { label: "linear-gradient", style: { backgroundImage: "linear-gradient(to right, #e8566c, #2c4f7c)" } },
  { label: "radial-gradient", style: { backgroundImage: "radial-gradient(circle, #ffd54a, #2c4f7c)" } },
  { label: "transform string", style: { transform: "rotate(20deg) scale(0.8)" } },
  { label: "transformOrigin", style: { transform: [{ rotate: "20deg" }], transformOrigin: "top left" } },
  { label: "PlatformColor holo_green_dark", style: { backgroundColor: PlatformColor("@android:color/holo_green_dark") } },
  { label: "PlatformColor ?attr/colorAccent", style: { backgroundColor: PlatformColor("?attr/colorAccent", "@android:color/holo_red_dark") } },
  { label: "hairlineWidth border", style: { borderWidth: StyleSheet.hairlineWidth, borderColor: "black" } },
  { label: "aspectRatio 3/1", style: { aspectRatio: "3/1", height: undefined, width: 120 } },
];

export function StylesDemo() {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: "white" }} contentContainerStyle={{ padding: 16, paddingTop: 48 }}>
      <For each={CASES}>
        {(item) => (
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 20 }}>
            <View testID={`style-${item.label}`} style={[{ width: 60, height: 40, backgroundColor: "#7fb3d5", borderRadius: 6 }, item.style]}>
              <Text style={{ fontSize: 10 }}>Ab</Text>
            </View>
            <Text style={{ marginLeft: 16, fontSize: 14 }}>{item.label}</Text>
          </View>
        )}
      </For>
      <Text style={{ fontVariant: "small-caps", fontSize: 18 }}>fontVariant small-caps</Text>
      <Text style={{ fontVariant: ["small-caps"], fontSize: 18 }}>fontVariant array Small-Caps</Text>
    </ScrollView>
  );
}
