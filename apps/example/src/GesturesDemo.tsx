import { For } from "solid-js";
import { ScrollView, Text, View } from "@solid-native/core";
import { createUIMemo, createUIValue, interpolate, pan, withSpring } from "@solid-native/animated";
import { Button, Row } from "./App";

/**
 * UI-thread events on device (docs/animated.md): a list whose scroll offset, read by an
 * `onScrollUI` worklet, shrinks the header above it, and a card dragged by a `pan` that springs
 * back on release. Neither involves JS after setup: "Block JS 3 s" doesn't stop them. Launch
 * with `--es screen gestures`.
 */
export function GesturesDemo() {
  const scrollY = createUIValue(0);
  const dragX = createUIValue(0);
  const dragY = createUIValue(0);
  const headerHeight = createUIMemo(() => interpolate(scrollY(), [0, 300], [160, 56], "clamp"));
  const rows = Array.from({ length: 60 }, (_, i) => i);
  const drag = pan({
    onUpdate: (event) => {
      "worklet";
      dragX.set(event.translationX);
      dragY.set(event.translationY);
    },
    onEnd: (event) => {
      "worklet";
      dragX.set(withSpring(0, { velocity: event.velocityX }));
      dragY.set(withSpring(0, { velocity: event.velocityY }));
    },
  });

  return (
    <View style={{ flex: 1, paddingTop: 48, backgroundColor: "white" }}>
      <Row>
        <Button
          testID="block"
          label="Block JS 3 s"
          onPress={() => {
            const end = performance.now() + 3000;
            while (performance.now() < end) {
              // Only the UI thread runs meanwhile.
            }
          }}
        />
      </Row>
      <View testID="header" style={{ height: headerHeight, backgroundColor: "#2b6cb0", justifyContent: "flex-end", padding: 8 }}>
        <Text style={{ color: "white", fontSize: 20 }}>Scroll me</Text>
      </View>
      <ScrollView testID="list" style={{ flex: 1 }} onScrollUI={(event: { contentOffset: { y: number } }) => scrollY.set(event.contentOffset.y)}>
        <For each={rows}>
          {(i) => (
            <View style={{ height: 48, justifyContent: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderColor: "#e2e8f0" }}>
              <Text>Row {i}</Text>
            </View>
          )}
        </For>
      </ScrollView>
      <View
        testID="card"
        style={{
          position: "absolute",
          right: 24,
          bottom: 48,
          width: 96,
          height: 96,
          borderRadius: 16,
          backgroundColor: "#dd6b20",
          transform: [{ translateX: dragX }, { translateY: dragY }],
        }}
        {...drag}
      />
    </View>
  );
}
