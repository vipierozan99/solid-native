import { createSignal, Errored } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { Pressable, SafeAreaProvider, safeAreaInsets, StatusBar, Text, View } from "@vipierozan99/solid-native-core";
import { createUIValue, withSpring } from "@vipierozan99/solid-native-animated";

declare const __DEV__: boolean;

/**
 * The root: a SafeAreaProvider, so screens below can read the insets of the system bars, inside
 * a boundary for render errors.
 */
export function App() {
  return (
    <CrashScreen>
      <SafeAreaProvider>
        <Home />
      </SafeAreaProvider>
    </CrashScreen>
  );
}

/**
 * In a release build, a component that throws while rendering shows this screen instead of
 * leaving the app blank. In dev, the error overlay shows the error and its source instead (an
 * `Errored` here would take the errors from it). Errors thrown in event handlers, timers and
 * promises aren't render errors: React Native's handler gets them, and in release it closes the
 * app, as in any React Native app.
 */
function CrashScreen(props: { children: JSX.Element }) {
  return (
    <>
      {__DEV__ ? (
        props.children
      ) : (
        <Errored
          fallback={(error, reset) => {
            // Logcat, and any crash reporter that collects console errors.
            console.error(error());
            return (
              <View style={{ flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#f6f7f9" }}>
                <Text style={{ fontSize: 22, fontWeight: "700", color: "#111" }}>Something went wrong</Text>
                <Pressable testID="crash-retry" onPress={reset} style={{ marginTop: 24, alignSelf: "flex-start", paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, backgroundColor: "#2b6cb0" }}>
                  <Text style={{ color: "white", fontSize: 17, fontWeight: "600" }}>Try again</Text>
                </Pressable>
              </View>
            );
          }}
        >
          {props.children}
        </Errored>
      )}
    </>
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
      {/* Dark icons on the light background: the system's default may be light ones. */}
      <StatusBar barStyle="dark-content" />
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
          // 48 dp: Material's minimum touch target (SN_SMALL_TOUCH_TARGET under it).
          minHeight: 48,
          justifyContent: "center",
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
