// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const progress = createUIValue(0);
const RING = 2 * Math.PI * 40;

<Circle
  cx={50} cy={50} r={40} stroke="#2b6cb0" strokeWidth={12} fill="none"
  strokeDasharray={[RING, RING]}
  strokeDashoffset={createUIMemo(() => RING * (1 - progress()))}
/>;
<Circle
  cx={createUIMemo(() => 30 + 140 * progress())} cy={30} r={20}
  fill={createUIMemo(() => interpolateColor(progress(), [0, 1], ["#38a169", "#805ad5"]))}
/>;
<G rotation={createUIMemo(() => 45 * progress())} origin="30, 30">…</G>;

progress.set(withTiming(1));

export {};
