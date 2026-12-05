import { createSignal } from "solid-js";
import { ScrollView, Text, TextInput, type TextInputHandle } from "@solid-native/core";
import { Button, Row, Section, styles } from "./App";

const input = {
  height: 48,
  borderWidth: 1,
  borderColor: "#cbd5e0",
  borderRadius: 8,
  paddingHorizontal: 12,
  fontSize: 18,
  color: "#111",
  backgroundColor: "white",
};

/**
 * M4's `TextInput` (docs/textinput.md): native owns the text, `format` reshapes it on the UI
 * thread before it's drawn, and JS writes with commands. Launch with `--es screen textinput`
 * (which also logs what the "Code" field is drawn with: `adb logcat -s TextSampler`).
 */
export function TextInputDemo() {
  const [code, setCode] = createSignal("");
  const [phone, setPhone] = createSignal("");
  const [name, setName] = createSignal("");
  const [events, setEvents] = createSignal<string[]>([]);
  // The last two, newest last.
  const log = (event: string) => setEvents([...events().slice(-1), event]);
  let nameInput!: TextInputHandle;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ paddingTop: 56, paddingHorizontal: 16, paddingBottom: 80 }}>
      <Text style={styles.title}>Text input</Text>
      <Section title="Code: format on the UI thread (uppercase, letters and digits, 12 at most)">
        <TextInput
          testID="formatted"
          style={input}
          placeholder="Type a-b-c 1 2 3"
          autoCorrect={false}
          autoCapitalize="none"
          format={(text) => text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12)}
          onChangeText={setCode}
        />
        <Text testID="codeJS" style={[styles.muted, { marginTop: 6 }]}>
          JS sees: {code() || "—"}
        </Text>
      </Section>
      <Section title="Phone: a mask">
        <TextInput
          testID="phone"
          style={input}
          placeholder="(555) 123-4567"
          keyboardType="phone-pad"
          format={(text) => {
            const d = text.replace(/\D/g, "").slice(0, 10);
            if (d.length < 4) return d;
            if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
            return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
          }}
          onChangeText={setPhone}
        />
        <Text style={[styles.muted, { marginTop: 6 }]}>Digits: {phone().replace(/\D/g, "") || "—"}</Text>
      </Section>
      <Section title="Name: commands from JS">
        <TextInput
          testID="name"
          style={input}
          placeholder="Your name"
          ref={(handle) => (nameInput = handle)}
          onChangeText={setName}
          onFocus={() => log("focused")}
          onBlur={() => log("blurred")}
          onSubmitEditing={() => log(`submitted "${nameInput.text}"`)}
        />
        <Text testID="nameJS" style={[styles.muted, { marginVertical: 6 }]}>
          {name() ? `Hello, ${name()}` : "Type a name"} {events().length > 0 && `· ${events().join(", ")}`}
        </Text>
        <Row>
          <Button testID="fill" label="Set text" onPress={() => nameInput.setText("Ada Lovelace")} />
          <Button
            testID="selectFirst"
            label="Select first word"
            onPress={() => {
              const space = nameInput.text.indexOf(" ");
              nameInput.setSelection(0, space < 0 ? nameInput.text.length : space);
            }}
          />
          <Button testID="clear" label="Clear" onPress={() => nameInput.clear()} />
          <Button testID="focus" label="Focus" onPress={() => nameInput.focus()} />
          <Button testID="blur" label="Blur" onPress={() => nameInput.blur()} />
        </Row>
      </Section>
      <Row>
        <Button
          testID="block"
          label="Block JS 3 s"
          onPress={() => {
            const end = performance.now() + 3000;
            while (performance.now() < end) {
              // Formatting goes on: it runs on the UI thread.
            }
          }}
        />
      </Row>
    </ScrollView>
  );
}
