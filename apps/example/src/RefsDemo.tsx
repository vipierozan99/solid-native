import { createSignal, For } from "solid-js";
import { Pressable, ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import {
  createScrollOffset,
  createUIMemo,
  createUIRef,
  createUIValue,
  interpolate,
  measure,
  readOnUI,
  scrollTo,
  toJS,
} from "@vipierozan99/solid-native-animated";
import { createTapGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import { styles } from "./App";

const ROW = 60;

/**
 * Refs on the UI thread (docs/animated.md, "Refs"): a list's offset as a UI value
 * (`createScrollOffset`) fades the bar above it; a tap gesture's worklet scrolls the list
 * (`scrollTo`) and measures a box (`measure`), with no JS between the tap and the result. A
 * Pressable's `onPress`, on JS, reads the offset synchronously (`readOnUI`).
 * Launch with `--es screen refs`.
 */
export function RefsDemo() {
  const list = createUIRef();
  const box = createUIRef();
  const offset = createScrollOffset(list);
  const shownOffset = toJS(createUIMemo(() => Math.round(offset())), 0);
  const measured = createUIValue("not measured");
  const measuredText = toJS(measured, "not measured");
  const [read, setRead] = createSignal("not read");

  const jump = createTapGesture({
    onActivate: () => {
      "worklet";
      scrollTo(list, 0, 20 * ROW, false);
    },
  });
  const measureBox = createTapGesture({
    onActivate: () => {
      "worklet";
      const layout = measure(box);
      measured.set(layout ? `${Math.round(layout.width)}x${Math.round(layout.height)} at ${Math.round(layout.pageX)},${Math.round(layout.pageY)}` : "unmounted");
    },
  });

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
      <View
        testID="refs-bar"
        style={{ padding: 12, backgroundColor: "#2c4f7c", opacity: createUIMemo(() => interpolate(offset(), [0, 600], [1, 0.3], "clamp")) }}
      >
        <Text testID="refs-offset" style={{ color: "white" }}>{`offset ${shownOffset()}`}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 8, padding: 8 }}>
        <GestureDetector gesture={jump}>
          <View testID="refs-jump" style={[styles.button, { flex: 1 }]}>
            <Text style={{ color: "white", textAlign: "center" }}>Jump to row 20</Text>
          </View>
        </GestureDetector>
        <GestureDetector gesture={measureBox}>
          <View testID="refs-measure" style={[styles.button, { flex: 1 }]}>
            <Text style={{ color: "white", textAlign: "center" }}>Measure box</Text>
          </View>
        </GestureDetector>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 8 }}>
        <View testID="refs-box" ref={box} style={{ width: 80, height: 40, backgroundColor: "#e07a5f", borderRadius: 6 }} />
        <Text testID="refs-measured">{measuredText()}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 8 }}>
        <Pressable
          testID="refs-read"
          onPress={() => setRead(`read ${Math.round(readOnUI(offset))}`)}
          style={[styles.button, { minHeight: 48, justifyContent: "center" }]}
        >
          <Text style={styles.buttonLabel}>Read offset</Text>
        </Pressable>
        <Text testID="refs-read-value">{read()}</Text>
      </View>
      <ScrollView testID="refs-list" ref={list} style={{ flex: 1 }}>
        <For each={Array.from({ length: 40 }, (_, i) => i)}>
          {(i) => (
            <View testID={`refs-row-${i}`} style={{ height: ROW, justifyContent: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderColor: "#ddd" }}>
              <Text>{`Row ${i}`}</Text>
            </View>
          )}
        </For>
      </ScrollView>
    </View>
  );
}
