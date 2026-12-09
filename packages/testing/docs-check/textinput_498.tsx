// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
<TextInput
  autoCapitalize="characters"
  autoCorrect={false}
  onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase, maxLength(12))}
  onChangeText={setCode}
/>

export {};
