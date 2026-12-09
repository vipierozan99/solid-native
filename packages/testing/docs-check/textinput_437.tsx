// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const [draft, setDraft] = createSignal("");

<TextInput ref={(h) => (input = h)} onChangeText={setDraft} />;

// JS → native, visibly a command: asynchronous, and refused if the user typed since.
createEffect(
  () => draft(),
  (text) => input.setText(text),
);

export {};
