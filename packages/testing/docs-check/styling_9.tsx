// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { colorScheme, PlatformColor, StyleSheet, Text, View, windowDimensions } from "@vipierozan99/solid-native-core";

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, boxShadow: "0 2px 6px rgba(0,0,0,0.2)" },
  title: { fontWeight: "600", color: PlatformColor("?attr/colorAccent") },
});

<View style={[styles.card, { backgroundColor: colorScheme() === "dark" ? "#222" : "white" }]}>
  <Text style={[styles.title, { fontSize: windowDimensions().width > 600 ? 22 : 18 }]}>Hi</Text>
</View>;

export {};
