// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const Blur = nativeComponent<{ blurAmount?: number; overlayColor?: string; onBlurEnd?: () => void }>(
  "BlurView", // the name its spec gives codegenNativeComponent
  { colors: ["overlayColor"] },
);
<Blur blurAmount={10} overlayColor="#0003" style={{ flex: 1 }} onBlurEnd={() => {}} />

export {};
