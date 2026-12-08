import { createSignal, For } from "solid-js";
import {
  createUIMemo,
  interpolate,
  KeyboardGestureArea,
  keyboardHeight,
  keyboardProgress,
  KeyboardProvider,
  toJS,
  toUI,
} from "@vipierozan99/solid-native-animated";
import {
  KeyboardAvoidingView,
  Pressable,
  safeAreaInsets,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputHandle,
  View,
  windowDimensions,
} from "@vipierozan99/solid-native-core";
import { Button, Row, styles, useScreenTop } from "./App";

type Behavior = "padding" | "height" | "position";

/**
 * The keyboard as UI values (docs/animated.md, "Keyboard"): a chat whose input rides the
 * keyboard (KeyboardAvoidingView below a KeyboardProvider), a button that follows its height
 * and a scrim behind the composer that follows its progress, all frame by frame on the UI
 * thread. Launch with `--es screen keyboard`.
 */
export function KeyboardDemo() {
  return (
    <KeyboardProvider>
      <Chat />
    </KeyboardProvider>
  );
}

function Chat() {
  const top = useScreenTop();
  const height = keyboardHeight();
  const progress = keyboardProgress();
  const [behavior, setBehavior] = createSignal<Behavior>("padding");
  const [messages, setMessages] = createSignal([
    "Tap the field below: it moves with the keyboard, frame by frame.",
    "The blue button rides the keyboard; the rest dims as it rises.",
  ]);
  const [draft, setDraft] = createSignal("");
  // The keyboard's height in JS, rounded: a few updates per move, not one per frame.
  const shown = toJS(
    createUIMemo(() => Math.round(height())),
    0,
  );
  const lift = createUIMemo(() => -height());
  const dim = createUIMemo(() => interpolate(progress(), [0, 1], [0, 0.25]));
  // Clear of the navigation bar while the keyboard is down; as it rises over the bar, the
  // padding gives way, so the composer ends up right on the keyboard.
  const insets = safeAreaInsets();
  const barUI = toUI(() => insets().bottom);
  const composerBottom = createUIMemo(
    () => 12 + Math.max(0, barUI() - height()),
  );
  // Native owns the input's text: clearing it is a command through its handle.
  let input: TextInputHandle | undefined;
  const send = () => {
    if (!draft()) return;
    setMessages([...messages(), draft()]);
    setDraft("");
    input?.clear();
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#f6f7f9" }}>
      <KeyboardAvoidingView
        testID="kav"
        behavior={behavior()}
        style={{ flex: 1, paddingTop: top }}
        contentContainerStyle={{ flex: 1 }}
      >
        <View style={{ paddingHorizontal: 16 }}>
          <Text style={styles.title}>Keyboard</Text>
          <Text testID="keyboard-height" style={styles.muted}>
            {`keyboard ${shown()} dp · window ${Math.round(windowDimensions().height)} dp · ${behavior()}`}
          </Text>
          <Row>
            <For each={["padding", "height", "position"] as const}>
              {(b) => (
                <Button
                  testID={`behavior-${b}`}
                  label={b}
                  onPress={() => setBehavior(b)}
                />
              )}
            </For>
          </Row>
        </View>
        {/* Swipe down over the messages to drag the keyboard shut (Android 11+). */}
        <KeyboardGestureArea testID="keyboard-area" style={{ flex: 1 }} offset={64}>
        <ScrollView
          testID="messages"
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, gap: 8 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <For each={messages()}>
            {(message) => (
              <View
                style={{
                  alignSelf: "flex-start",
                  backgroundColor: "white",
                  borderRadius: 12,
                  padding: 10,
                  maxWidth: "80%",
                }}
              >
                <Text style={{ color: "#111" }}>{message}</Text>
              </View>
            )}
          </For>
        </ScrollView>
        </KeyboardGestureArea>
        {/* Later siblings draw on top: this dims everything drawn before it (the header and the
            messages) as the keyboard rises, while the composer and the riding button, drawn
            after it, stay bright. It takes no touches. */}
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: "black", opacity: dim },
          ]}
          pointerEvents="none"
        />
        <View
          testID="composer"
          style={{
            flexDirection: "row",
            gap: 8,
            padding: 12,
            paddingBottom: composerBottom,
            backgroundColor: "white",
            borderTopWidth: 1,
            borderColor: "#e2e8f0",
          }}
        >
          <TextInput
            testID="message"
            ref={(handle) => (input = handle)}
            onChangeText={setDraft}
            onSubmitEditing={send}
            placeholder="Message"
            style={{
              flex: 1,
              borderRadius: 18,
              paddingHorizontal: 14,
              height: 40,
              backgroundColor: "#f1f5f9",
              color: "#111",
            }}
          />
          <Button testID="send" label="Send" onPress={send} />
        </View>
      </KeyboardAvoidingView>
      <Pressable
        testID="riding"
        onPress={() =>
          setMessages([...messages(), "Pressed the riding button"])
        }
        style={{
          position: "absolute",
          right: 16,
          bottom: 140,
          width: 52,
          height: 52,
          borderRadius: 26,
          backgroundColor: "#2b6cb0",
          alignItems: "center",
          justifyContent: "center",
          transform: [{ translateY: lift }],
        }}
      >
        <Text style={{ color: "white", fontSize: 22 }}>↑</Text>
      </Pressable>
    </View>
  );
}
