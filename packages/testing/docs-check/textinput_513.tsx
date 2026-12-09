// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
const phone = mask("(999) 999-9999");

<TextInput
  keyboardType="phone-pad"
  onChangeUI={phone}
  onChangeText={(text) => setDigits(phone.unmask(text))} // "5551234567"
/>

export {};
