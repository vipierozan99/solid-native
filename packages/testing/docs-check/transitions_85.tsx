// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const progress = createUIValue(1);
const drag = createPanGesture({
  onActivate: () => { "worklet"; progress.set(0); scheduleOnRN(toggle); },
  onUpdate: (e) => { "worklet"; progress.set(Math.min(Math.abs(e.translationY) / 200, 1)); },
  onDeactivate: () => {
    "worklet";
    if (progress() > 0.4) progress.set(withTiming(1));
    else progress.set(withTiming(0, {}, (done) => { "worklet"; if (done) scheduleOnRN(toggle); }));
  },
});
<GestureDetector gesture={drag}>
  <View layout={LinearTransition.progress(progress)} style={{ height: open() ? 320 : 100 }} />
</GestureDetector>

export {};
