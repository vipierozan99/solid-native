import { createSignal } from "solid-js";
import { Pressable, SafeAreaProvider, safeAreaInsets, Text, View } from "@solid-native/core";
import { createUIValue, withSpring } from "@solid-native/animated";

/** The root: a SafeAreaProvider, so screens below can read the insets of the system bars. */
export function App() {
  return (
    <SafeAreaProvider>
      <Home />
    </SafeAreaProvider>
  );
}

/**
 * Your app. Edit it and save: fast refresh swaps the component in place, and errors show over
 * the app until the fix is saved.
 */
function Home() {
  const [count, setCount] = createSignal(0);
  // A UI-thread value: its spring runs on the UI thread, without JS, every frame.
  const x = createUIValue(0);
  // A signal: the padding follows the insets when they change (rotation, a cutout).
  const insets = safeAreaInsets();

  return (
    <View style={{ flex: 1, paddingTop: insets().top + 48, paddingHorizontal: 24, backgroundColor: "#f6f7f9" }}>
      <Text style={{ fontSize: 32, fontWeight: "700", color: "#111" }}>Hello, Solid Native</Text>
      <Text style={{ fontSize: 16, color: "#4a5568", marginTop: 8 }}>Edit src/App.tsx and save.</Text>

      <Pressable
        testID="count"
        onPress={() => {
          const next = count() + 1;
          setCount(next);
          x.set(withSpring(next % 2 === 1 ? 200 : 0, { damping: 12, stiffness: 160 }));
        }}
        style={({ pressed }) => ({
          marginTop: 32,
          alignSelf: "flex-start",
          paddingHorizontal: 20,
          paddingVertical: 12,
          borderRadius: 10,
          backgroundColor: pressed ? "#2c5282" : "#2b6cb0",
        })}
      >
        <Text style={{ color: "white", fontSize: 17, fontWeight: "600" }}>Tapped {count()} times</Text>
      </Pressable>

      <View style={{ marginTop: 32, width: 48, height: 48, borderRadius: 12, backgroundColor: "#38a169", transform: [{ translateX: x }] }} />
    </View>
  );
}
