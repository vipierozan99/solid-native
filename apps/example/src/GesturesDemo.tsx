import { For } from "solid-js";
import { ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, interpolate, withSpring } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import { Button, Row } from "./App";

/**
 * UI-thread events on device (docs/animated.md): a list whose scroll offset, read by an
 * `onScrollUI` worklet, shrinks the header above it, and a card dragged by a pan gesture
 * (docs/gestures.md) that springs back on release, and a card inside the list, whose pan wins
 * over the list's scroll when it activates first. None of it involves JS after setup: "Block JS 3 s" doesn't stop them. Launch
 * with `--es screen gestures`.
 */
export function GesturesDemo() {
  const scrollY = createUIValue(0);
  const dragX = createUIValue(0);
  const dragY = createUIValue(0);
  const headerHeight = createUIMemo(() => interpolate(scrollY(), [0, 300], [160, 56], "clamp"));
  const rows = Array.from({ length: 60 }, (_, i) => i);
  // Inside the list: once the pan activates, RNGH cancels the list's scroll for this touch.
  const innerX = createUIValue(0);
  const innerY = createUIValue(0);
  const innerDrag = createPanGesture({
    onUpdate: (event) => {
      "worklet";
      innerX.set(event.translationX);
      innerY.set(event.translationY);
    },
    onDeactivate: () => {
      "worklet";
      innerX.set(withSpring(0));
      innerY.set(withSpring(0));
    },
  });
  const drag = createPanGesture({
    onUpdate: (event) => {
      "worklet";
      dragX.set(event.translationX);
      dragY.set(event.translationY);
    },
    onDeactivate: (event) => {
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
        <GestureDetector gesture={innerDrag}>
          <View
            testID="innerCard"
            style={{
              margin: 16,
              height: 80,
              borderRadius: 12,
              backgroundColor: "#805ad5",
              transform: [{ translateX: innerX }, { translateY: innerY }],
            }}
          />
        </GestureDetector>
        <For each={rows}>
          {(i) => (
            <View style={{ height: 48, justifyContent: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderColor: "#e2e8f0" }}>
              <Text>Row {i}</Text>
            </View>
          )}
        </For>
      </ScrollView>
      <GestureDetector gesture={drag}>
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
        />
      </GestureDetector>
    </View>
  );
}
