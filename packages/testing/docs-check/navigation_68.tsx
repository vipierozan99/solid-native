// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
nav.setOptions({
  headerRight: ({ tintColor }) => (
    <Pressable onPress={() => nav.push("compose")} hitSlop={8}>
      <Text style={{ color: tintColor, fontSize: 18 }}>+</Text>
    </Pressable>
  ),
  headerSearchBarOptions: {
    placeholder: "Search messages",
    onChangeText: (event) => setQuery(event.nativeEvent.text),
    ref: (bar) => (search = bar), // focus, blur, clearText, setText, cancelSearch
  },
});

export {};
