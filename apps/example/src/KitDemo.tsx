import { createSignal, Show } from "solid-js";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  Switch,
  Text,
  TextInput,
  View,
} from "@vipierozan99/solid-native-core";
import { Button, Row, Section, styles, useScreenTop } from "./App";

/**
 * The component kit: Switch, ActivityIndicator, Image, StatusBar, Modal, SafeAreaView,
 * KeyboardAvoidingView, and a pull-to-refresh RefreshControl on the screen's ScrollView.
 * Launch with `--es screen kit`.
 */
export function KitDemo() {
  const top = useScreenTop();
  const [refreshing, setRefreshing] = createSignal(false);
  const [refreshes, setRefreshes] = createSignal(0);
  const refresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshes(refreshes() + 1);
      setRefreshing(false);
    }, 1200);
  };

  return (
    <ScrollView
      testID="kit"
      style={{ flex: 1, backgroundColor: "#f6f7f9" }}
      contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 120 }}
      refreshControl={<RefreshControl refreshing={refreshing()} onRefresh={refresh} colors={["#2c4f7c", "#e53e3e"]} />}
    >
      <Text style={styles.title}>Component kit</Text>
      <Text testID="kit-refreshes" style={[styles.muted, { marginBottom: 12 }]}>
        Pull down to refresh: refreshed {refreshes()} times
      </Text>
      <Switches />
      <Spinners />
      <Images />
      <Bar />
      <Modals />
    </ScrollView>
  );
}

function Switches() {
  const [wifi, setWifi] = createSignal(true);
  const [locked, setLocked] = createSignal(false);
  return (
    <Section title="Switch: controlled, colors, disabled">
      <View style={{ gap: 10 }}>
        <Row>
          <Switch testID="kit-wifi" value={wifi()} onValueChange={setWifi} thumbColor="white" trackColor={{ false: "#ccc", true: "#38a169" }} />
          <Text>Wi-Fi {wifi() ? "on" : "off"}</Text>
        </Row>
        <Row>
          {/* The app never takes the toggle, so native flips back. */}
          <Switch testID="kit-locked" value={locked()} onValueChange={() => setLocked(locked())} />
          <Text>Ignores toggles</Text>
        </Row>
        <Row>
          <Switch value disabled />
          <Text style={styles.muted}>Disabled</Text>
        </Row>
      </View>
    </Section>
  );
}

function Spinners() {
  const [animating, setAnimating] = createSignal(true);
  return (
    <Section title="ActivityIndicator">
      <Row>
        <ActivityIndicator animating={animating()} />
        <ActivityIndicator animating={animating()} size="large" color="#e53e3e" />
        <ActivityIndicator animating={animating()} size={48} color="#805ad5" />
        <Button label={animating() ? "Stop" : "Start"} onPress={() => setAnimating(!animating())} />
      </Row>
    </Section>
  );
}

function Images() {
  const [status, setStatus] = createSignal("loading…");
  const [mode, setMode] = createSignal<"cover" | "contain" | "stretch" | "center">("cover");
  const modes = ["cover", "contain", "stretch", "center"] as const;
  return (
    <Section title="Image: remote, resizeMode, tintColor, events">
      <Row>
        <Image
          testID="kit-image"
          source={{ uri: "https://picsum.photos/id/1025/300/200" }}
          resizeMode={mode()}
          style={{ width: 120, height: 120, borderRadius: 8, backgroundColor: "#eef1f5" }}
          onLoadStart={() => setStatus("loading…")}
          onLoad={(event) => setStatus(`loaded ${event.nativeEvent.source.width}×${event.nativeEvent.source.height}`)}
          onError={(event) => setStatus(`error: ${event.nativeEvent.error}`)}
        />
        <Image source={{ uri: "https://picsum.photos/id/1025/300/200" }} blurRadius={6} style={{ width: 60, height: 60, borderRadius: 30 }} />
        <Image source={{ uri: "https://dummyjson.com/icon/solid/64" }} tintColor="#2c4f7c" style={{ width: 40, height: 40 }} />
      </Row>
      <Text testID="kit-image-status" style={[styles.muted, { marginVertical: 6 }]}>
        {status()}
      </Text>
      <Row>
        <Button label={`resizeMode: ${mode()}`} onPress={() => setMode(modes[(modes.indexOf(mode()) + 1) % modes.length]!)} />
      </Row>
    </Section>
  );
}

function Bar() {
  const [dark, setDark] = createSignal(true);
  const [hidden, setHidden] = createSignal(false);
  return (
    <Section title="StatusBar">
      {/* Mounted while this screen is: leaving it goes back to the app's bar. */}
      <StatusBar barStyle={dark() ? "dark-content" : "light-content"} hidden={hidden()} />
      <Text style={[styles.muted, { marginBottom: 8 }]}>Height: {Math.round(StatusBar.currentHeight ?? 0)} dp</Text>
      <Row>
        <Button label={dark() ? "Light icons" : "Dark icons"} onPress={() => setDark(!dark())} />
        <Button label={hidden() ? "Show" : "Hide"} onPress={() => setHidden(!hidden())} />
      </Row>
    </Section>
  );
}

function Modals() {
  const [dialog, setDialog] = createSignal(false);
  const [form, setForm] = createSignal(false);
  const [name, setName] = createSignal("");
  return (
    <Section title="Modal, SafeAreaView, KeyboardAvoidingView">
      <Row>
        <Button testID="kit-dialog" label="Dialog" onPress={() => setDialog(true)} />
        <Button testID="kit-form" label="Form" onPress={() => setForm(true)} />
      </Row>
      <Show when={name()}>
        <Text style={[styles.muted, { marginTop: 8 }]}>Saved: {name()}</Text>
      </Show>

      {/* Transparent, fading: a dialog over the screen. Back closes it. */}
      <Modal visible={dialog()} transparent animationType="fade" onRequestClose={() => setDialog(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", justifyContent: "center", padding: 32 }}>
          <View testID="kit-dialog-box" style={{ backgroundColor: "white", borderRadius: 12, padding: 20, gap: 12 }}>
            <Text style={{ fontSize: 18, fontWeight: "600", color: "#111" }}>A dialog</Text>
            <Text style={styles.muted}>In a window of its own: Back asks it to close.</Text>
            <Row>
              <Button testID="kit-dialog-close" label="Close" onPress={() => setDialog(false)} />
            </Row>
          </View>
        </View>
      </Modal>

      {/* Full screen, sliding up: safe-area padding, and the field kept above the keyboard. */}
      <Modal visible={form()} animationType="slide" onRequestClose={() => setForm(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1, padding: 16 }}>
            <Text style={styles.title}>Your name</Text>
            <Text style={[styles.muted, { flex: 1 }]}>The field sits at the bottom; when the keyboard opens, the view pads by what it covers.</Text>
            <TextInput
              testID="kit-name"
              defaultValue={name()}
              placeholder="Name"
              onChangeText={setName}
              style={{ backgroundColor: "white", borderRadius: 8, padding: 12, marginBottom: 12, color: "#111" }}
            />
            <Row>
              <Button testID="kit-form-done" label="Done" onPress={() => setForm(false)} />
            </Row>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </Section>
  );
}
