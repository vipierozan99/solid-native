// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { View, Text, TextInput, Pressable, Button, ScrollView, List, Image, Switch, Modal, StyleSheet } from "@vipierozan99/solid-native-core";
import { createSignal, createMemo, createEffect, Show, For } from "solid-js";
function Login() {
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  let passwordInput!: TextInputHandle;
  return (
    <View>
      <TextInput
        placeholder="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        returnKeyType="next"
        onChangeText={setEmail}
        onSubmitEditing={() => passwordInput.focus()}
      />
      <TextInput
        ref={(h) => (passwordInput = h)}
        placeholder="Password"
        secureTextEntry
        returnKeyType="go"
        onChangeText={setPassword}
        onSubmitEditing={() => signIn(email(), password())}
      />
    </View>
  );
}

export {};
