// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { createPanGesture, createTapGesture, exclusive, GestureDetector } from "@vipierozan99/solid-native-gestures";

const x = createUIValue(0);
const pan = createPanGesture({
  activeOffsetX: [-10, 10],
  onUpdate: (e) => {
    "worklet";
    x.set(e.translationX);
  },
  onDeactivate: (e) => {
    "worklet";
    x.set(withSpring(0, { velocity: e.velocityX }));
  },
});
const tap = createTapGesture({ numberOfTaps: 2, onActivate: () => setLiked(true) });

<GestureDetector gesture={exclusive(tap, pan)}>
  <View style={{ transform: [{ translateX: x }] }} />
</GestureDetector>

export {};
