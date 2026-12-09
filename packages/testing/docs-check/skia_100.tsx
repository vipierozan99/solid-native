// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const t = createUIValue(0);
t.set(withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1));

<Canvas style={{ width: 200, height: 100 }}>
  <Circle
    cx={createUIMemo(() => 100 + 70 * Math.cos(2 * Math.PI * t()))}
    cy={50}
    r={12}
    color={createUIMemo(() => interpolateColor(t(), [0, 1], ["#e53e3e", "#805ad5"]))}
  />
  <Path path={createUIMemo(() => interpolatePaths(t(), [0, 1], [square, diamond]))} color="green" />
  <Group transform={[{ rotate: angle }]}>…</Group>
</Canvas>;

export {};
