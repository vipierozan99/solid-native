import { createSignal, onCleanup } from "solid-js";
import {
  Alert,
  Appearance,
  AppState,
  colorScheme,
  Dimensions,
  fontScale,
  I18nManager,
  Linking,
  PermissionsAndroid,
  PixelRatio,
  safeAreaInsets,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  ToastAndroid,
  Vibration,
  View,
  windowDimensions,
} from "@vipierozan99/solid-native-core";
import { Button, styles } from "./App";

/** RN's imperative APIs from core, and the environment as signals (docs/styling.md). */
export function ApisDemo() {
  const [result, setResult] = createSignal("—");
  const [appState, setAppState] = createSignal<string>(AppState.currentState ?? "unknown");
  const subscription = AppState.addEventListener("change", (state) => setAppState((history) => `${history}→${state}`));
  onCleanup(() => subscription.remove());
  const dark = () => colorScheme() === "dark";
  const insets = safeAreaInsets();

  return (
    <ScrollView style={{ flex: 1, backgroundColor: dark() ? "#111" : "#f6f7f9" }} contentContainerStyle={{ padding: 16, paddingTop: 48 }}>
      <Text style={[styles.title, dark() && local.light]}>APIs</Text>

      <View style={[styles.section, dark() && local.darkSection]}>
        <Text style={styles.sectionTitle}>Environment (signals)</Text>
        <Text testID="env" style={dark() && local.light}>
          {`window ${Math.round(windowDimensions().width)}×${Math.round(windowDimensions().height)} · fontScale ${fontScale()} · ${colorScheme()}`}
        </Text>
        <Text testID="insets" style={dark() && local.light}>
          {`safe area: top ${Math.round(insets().top)} · bottom ${Math.round(insets().bottom)} · left ${Math.round(insets().left)} · right ${Math.round(insets().right)}`}
        </Text>
        <Text testID="static" style={dark() && local.light}>
          {`${Platform.OS} · PixelRatio ${PixelRatio.get()} · screen ${Math.round(Dimensions.get("screen").width)} · RTL ${I18nManager.isRTL} · AppState ${appState()}`}
        </Text>
        <View style={styles.row}>
          <Button label="Dark" onPress={() => Appearance.setColorScheme("dark")} />
          <Button label="Light" onPress={() => Appearance.setColorScheme("light")} />
          <Button label="System" onPress={() => Appearance.setColorScheme("unspecified")} />
        </View>
      </View>

      <View style={[styles.section, dark() && local.darkSection]}>
        <Text style={styles.sectionTitle}>Calls</Text>
        <Text testID="result" style={dark() && local.light}>{`Result: ${result()}`}</Text>
        <View style={styles.row}>
          <Button
            label="Alert"
            onPress={() =>
              Alert.alert("Solid Native", "Pick one", [
                { text: "Cancel", style: "cancel", onPress: () => setResult("alert: cancel") },
                { text: "OK", onPress: () => setResult("alert: ok") },
              ])
            }
          />
          <Button label="Toast" onPress={() => (ToastAndroid.show("Hello from Solid", ToastAndroid.SHORT), setResult("toast"))} />
          <Button label="Vibrate" onPress={() => (Vibration.vibrate(80), setResult("vibrate"))} />
          <Button
            label="Share"
            onPress={() =>
              Share.share({ message: "Shared from Solid Native" }).then(
                (r) => setResult(`share: ${r.action}`),
                (e: Error) => setResult(`share error: ${e.message}`),
              )
            }
          />
          <Button
            label="Can open"
            onPress={() => Linking.canOpenURL("https://example.com").then((ok) => setResult(`canOpenURL: ${ok}`), (e: Error) => setResult(`canOpenURL error: ${e.message}`))}
          />
          <Button label="Settings" onPress={() => Linking.openSettings().then(() => setResult("openSettings"))} />
          <Button
            label="Camera perm"
            onPress={() => PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA).then((ok) => setResult(`camera granted: ${ok}`))}
          />
        </View>
      </View>
    </ScrollView>
  );
}

const local = StyleSheet.create({
  light: { color: "#eee" },
  darkSection: { backgroundColor: "#222" },
});
