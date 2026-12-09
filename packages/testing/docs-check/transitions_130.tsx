// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
<View presenceMode="wait">
  <Show when={step()} keyed>
    {(s) => <View entering={FadeIn} exiting={FadeOut}>...</View>}
  </Show>
</View>

export {};
