// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
it("asks before deleting", () => {
  render(() => <TodoRow todo={milk} />);
  fireEvent.press(screen.getByText("Delete"));
  expect(native.alerts[0].title).toBe("Delete Milk?");
  native.pressAlertButton("Delete");
  expect(screen.queryByText("Milk")).toBeNull();
});

export {};
