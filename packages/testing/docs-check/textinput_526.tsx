// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
<TextInput
  placeholder="Search"
  returnKeyType="search"
  onChangeText={(text, { composing }) => {
    if (!composing) setQuery(text); // a debounced resource reads query()
  }}
/>

export {};
