import { createSignal, For } from "solid-js";
import {
  Button as RNButton,
  Pressable,
  ScrollView,
  Text,
  TouchableHighlight,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "@solid-native/core";
import { Row, Section, styles, useScreenTop } from "./App";

const SWATCHES = ["#e53e3e", "#dd6b20", "#d69e2e", "#38a169", "#319795", "#3182ce", "#5a67d8", "#805ad5", "#d53f8c"];

/**
 * `@solid-native/core`'s components beyond the basics: nested text (spans become
 * `RCTVirtualText`), Pressable's pressed state and events (Tab focuses it, Enter presses it), and
 * a horizontal ScrollView in the page's vertical one (padded so the page scrolls: a vertical drag on the swatches scrolls it).
 * Launch with `--es screen components`.
 */
export function ComponentsDemo() {
  const top = useScreenTop();
  const [events, setEvents] = createSignal<string[]>([]);
  const log = (event: string) => setEvents([event, ...events()].slice(0, 4));
  const [picked, setPicked] = createSignal(SWATCHES[0]!);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 900 }}>
      <Text style={styles.title}>Components</Text>
      <Section title="Nested text">
        <Text testID="nested" style={{ fontSize: 16, color: "#111" }}>
          Plain, <Text style={{ fontWeight: "700" }}>bold</Text>, <Text style={{ color: picked() }}>colored</Text> and{" "}
          <Text style={{ fontStyle: "italic", textDecorationLine: "underline" }}>
            italic <Text style={{ fontWeight: "700" }}>and bold</Text>
          </Text>{" "}
          spans in one paragraph.
        </Text>
      </Section>
      <Section title="Pressable">
        <Row>
          <Pressable
            testID="press"
            style={({ pressed }) => ({
              paddingVertical: 12,
              paddingHorizontal: 20,
              borderRadius: 10,
              backgroundColor: pressed ? "#1b3352" : "#2c4f7c",
              transform: [{ scale: pressed ? 0.96 : 1 }],
            })}
            onPressIn={() => log("pressIn")}
            onPressOut={() => log("pressOut")}
            onPress={() => log("press")}
            onLongPress={() => log("longPress")}
            onFocus={() => log("focus")}
            onBlur={() => log("blur")}
          >
            {(state) => <Text style={styles.buttonLabel}>{state.pressed ? "Pressed" : "Press or hold me"}</Text>}
          </Pressable>
        </Row>
        <Text testID="events" style={[styles.muted, { marginTop: 8 }]}>
          {events().length ? events().join(" ← ") : "No events yet"}
        </Text>
      </Section>
      <Section title="Touchables and Button (RN's, for ports)">
        <Row>
          <TouchableOpacity testID="touchOpacity" onPress={() => log("opacity")} style={{ padding: 12, borderRadius: 8, backgroundColor: "#2c4f7c" }}>
            <Text style={styles.buttonLabel}>Opacity</Text>
          </TouchableOpacity>
          <TouchableHighlight testID="touchHighlight" underlayColor="#e53e3e" onPress={() => log("highlight")} style={{ borderRadius: 8 }}>
            <View style={{ padding: 12, borderRadius: 8, backgroundColor: "#2c4f7c" }}>
              <Text style={styles.buttonLabel}>Highlight</Text>
            </View>
          </TouchableHighlight>
          <TouchableWithoutFeedback testID="touchPlain" onPress={() => log("plain")}>
            <View style={{ padding: 12, borderRadius: 8, backgroundColor: "#cbd5e0" }}>
              <Text>Plain</Text>
            </View>
          </TouchableWithoutFeedback>
        </Row>
        <View style={{ marginTop: 8 }}>
          <RNButton testID="rnButton" title="Button" onPress={() => log("button")} />
        </View>
      </Section>
      <Section title="Horizontal ScrollView (tap a color)">
        <ScrollView testID="swatches" horizontal contentContainerStyle={{ gap: 8 }}>
          <For each={SWATCHES}>
            {(color) => (
              <Pressable
                onPress={() => setPicked(color)}
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 12,
                  backgroundColor: color,
                  borderWidth: 3,
                  borderColor: picked() === color ? "#111" : "transparent",
                }}
              />
            )}
          </For>
        </ScrollView>
      </Section>
    </ScrollView>
  );
}
