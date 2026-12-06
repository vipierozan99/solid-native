import { For } from "solid-js";
import { Pressable, Text, View } from "@solid-native/core";
import { createUIMemo, createUIValue, interpolate, toJS, withSpring } from "@solid-native/animated";
import { createPanGesture, GestureDetector } from "@solid-native/gestures";
import { Button, Row, styles, useScreenTop } from "./App";

const SHEET = 560;
/** The sheet's translateY at each snap point: closed (its handle and title peek out), half open, open. */
const SNAPS = [SHEET - 64, SHEET - 280, 0];
const NAMES = ["closed", "half", "open"];
const SPRING = { damping: 24, stiffness: 240 };

/**
 * A bottom sheet on the UI thread: a pan gesture drags it, and on release it springs to the snap point
 * nearest to where its velocity is taking it. The backdrop dims with a UI memo of its position;
 * JS hears only the snap index (`toJS`), which turns the backdrop's touches on and off. Drags and
 * springs don't wait for JS: try it with "Block JS 3 s". Launch with `--es screen sheet`.
 */
export function SheetDemo() {
  const top = useScreenTop();
  const y = createUIValue(SNAPS[0]!);
  const snap = createUIValue(0);
  const from = createUIValue(0);
  const dim = createUIMemo(() => interpolate(y(), [0, SNAPS[0]!], [0.55, 0], "clamp"));
  const index = toJS(snap, 0);

  const to = (i: number, velocity = 0) => {
    "worklet";
    snap.set(i);
    y.set(withSpring(SNAPS[i]!, { ...SPRING, velocity }));
  };
  const drag = createPanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-10, 10],
    onActivate: () => {
      "worklet";
      from.set(y());
      // Caught mid-spring: hold it where it is.
      y.set(y());
    },
    onUpdate: (event) => {
      "worklet";
      const raw = from() + event.translationY;
      // Past the top it resists: a third of the finger's travel.
      y.set(raw < 0 ? raw / 3 : Math.min(raw, SNAPS[0]!));
    },
    onDeactivate: (event) => {
      "worklet";
      // Where it's heading: 150 ms more at the release velocity.
      const projected = y() + event.velocityY * 0.15;
      let best = 0;
      for (let i = 1; i < SNAPS.length; i++) {
        if (Math.abs(SNAPS[i]! - projected) < Math.abs(SNAPS[best]! - projected)) best = i;
      }
      to(best, event.velocityY);
    },
  });

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
      <View style={{ paddingTop: top, paddingHorizontal: 16 }}>
        <Text style={styles.title}>Bottom sheet</Text>
        <Text testID="sheetState" style={[styles.muted, { marginBottom: 12 }]}>
          Sheet: {NAMES[index() ?? 0]} (snap index {index()}, from toJS)
        </Text>
        <Row>
          <Button testID="openHalf" label="Half" onPress={() => to(1)} />
          <Button testID="openFull" label="Open" onPress={() => to(2)} />
          <Button
            testID="block"
            label="Block JS 3 s"
            onPress={() => {
              const end = performance.now() + 3000;
              while (performance.now() < end) {
                // The sheet drags and springs on the UI thread.
              }
            }}
          />
        </Row>
        <For each={Array.from({ length: 6 }, (_, i) => i)}>
          {(i) => (
            <View style={{ height: 64, marginTop: 12, borderRadius: 12, backgroundColor: i % 2 ? "#bee3f8" : "#c6f6d5" }} />
          )}
        </For>
      </View>
      <Pressable
        testID="backdrop"
        onPress={() => to(0)}
        pointerEvents={index() === 0 ? "none" : "auto"}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      >
        <View style={{ flex: 1, backgroundColor: "black", opacity: dim }} />
      </Pressable>
      <GestureDetector gesture={drag}>
        <View
          testID="sheet"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            // 200 more below the screen: what shows when it's pulled past the top.
            bottom: -200,
            height: SHEET + 200,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            backgroundColor: "white",
            paddingHorizontal: 20,
            transform: [{ translateY: y }],
          }}
        >
          <View style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: "#cbd5e0", marginVertical: 10 }} />
          <Text style={{ fontSize: 20, fontWeight: "600", color: "#111", marginBottom: 8 }}>Drag me</Text>
          <Text style={styles.muted}>
            Snaps to closed, half and open; a flick carries it to the next one. Tap the dimmed
            backdrop to close.
          </Text>
          <For each={["Share", "Duplicate", "Move to folder", "Rename", "Delete"]}>
            {(label) => (
              <View style={{ height: 52, justifyContent: "center", borderBottomWidth: 1, borderColor: "#edf2f7" }}>
                <Text style={{ fontSize: 17, color: label === "Delete" ? "#c53030" : "#111" }}>{label}</Text>
              </View>
            )}
          </For>
        </View>
      </GestureDetector>
    </View>
  );
}
