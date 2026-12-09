// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
<KeyboardProvider>
  <KeyboardGestureArea style={{ flex: 1 }} offset={64}>   {/* offset: the composer's height */}
    <ScrollView keyboardDismissMode="interactive">…</ScrollView>
  </KeyboardGestureArea>
  <Composer />
</KeyboardProvider>

export {};
