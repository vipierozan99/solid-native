import { createSignal } from "solid-js";
import { ScrollView, Switch, Text, TextInput, type KeyboardShouldPersistTaps, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { Button, Row, Section, styles, useScreenTop } from "./App";

const box = {
  borderWidth: 1,
  borderColor: "#cbd5e0",
  borderRadius: 8,
  paddingHorizontal: 12,
  fontSize: 18,
  color: "#111",
  backgroundColor: "white",
};
const input = { ...box, height: 48 };

/**
 * M4's `TextInput` (docs/textinput.md): native owns the text, `format` reshapes it on the UI
 * thread before it's drawn, and JS writes with commands. Launch with `--es screen textinput`
 * (which also logs what the "Code" field is drawn with: `adb logcat -s TextSampler`).
 * "Taps" switches the scroll view's `keyboardShouldPersistTaps`: with the keyboard up, a tap on
 * a button or the switch only hides it (`never`), presses and keeps it (`handled`, `always`).
 * "Drag" switches `keyboardDismissMode` between `none` and `on-drag`.
 */
export function TextInputDemo() {
  const top = useScreenTop();
  const [code, setCode] = createSignal("");
  const [phone, setPhone] = createSignal("");
  const [name, setName] = createSignal("");
  const [events, setEvents] = createSignal<string[]>([]);
  // The last two, newest last.
  const log = (event: string) => setEvents([...events().slice(-1), event]);
  let nameInput!: TextInputHandle;
  const [key, setKey] = createSignal("—");
  const [height, setHeight] = createSignal(0);
  const [selected, setSelected] = createSignal("—");
  const [selection, setSelection] = createSignal<{ start: number; end?: number } | undefined>(undefined);
  let notes!: TextInputHandle;
  const MODES = ["never", "handled", "always"] as const;
  const [taps, setTaps] = createSignal<KeyboardShouldPersistTaps>("never");
  const [pressCount, setPressCount] = createSignal(0);
  const [switched, setSwitched] = createSignal(false);
  const [dragDismiss, setDragDismiss] = createSignal(false);
  return (
    <ScrollView
      keyboardShouldPersistTaps={taps()}
      keyboardDismissMode={dragDismiss() ? "on-drag" : "none"}
      style={{ flex: 1, backgroundColor: "#f6f7f9" }}
      contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 80 }}
    >
      <Text style={styles.title}>Text input</Text>
      <Section title="Taps while the keyboard is up">
        <Row>
          <Button testID="taps" label={`Taps: ${taps()}`} onPress={() => setTaps(MODES[(MODES.indexOf(taps() as never) + 1) % MODES.length]!)} />
          <Button testID="count" label={`Pressed ${pressCount()}`} onPress={() => setPressCount(pressCount() + 1)} />
          <Switch testID="tapSwitch" value={switched()} onValueChange={setSwitched} />
        </Row>
        <Row>
          <Button testID="drag" label={`Drag: ${dragDismiss() ? "on-drag" : "none"}`} onPress={() => setDragDismiss(!dragDismiss())} />
        </Row>
      </Section>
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
      <Section title="Notes: multiline, grows from 1 to 5 lines; key presses; selection prop">
        <TextInput
          testID="notes"
          style={{ ...box, minHeight: 48, maxHeight: 160, paddingVertical: 10, textAlignVertical: "top" }}
          multiline
          placeholder="Type a few lines"
          ref={(handle) => (notes = handle)}
          selection={selection()}
          onKeyPress={(e) => setKey((e.nativeEvent as { key: string }).key)}
          onContentSizeChange={(e) => setHeight(Math.round((e.nativeEvent as { contentSize: { height: number } }).contentSize.height))}
          onSelectionChange={(e) => {
            const s = (e.nativeEvent as { selection: { start: number; end: number } }).selection;
            setSelected(s.start === s.end ? `cursor at ${s.start}` : `${s.start}–${s.end}`);
          }}
        />
        <Text testID="notesInfo" style={[styles.muted, { marginVertical: 6 }]}>
          Key: {key()} · content height: {height()} dp · {selected()}
        </Text>
        <Row>
          <Button testID="selectAll" label="Select all" onPress={() => setSelection({ start: 0, end: notes.text.length })} />
          <Button testID="cursorStart" label="Cursor to start" onPress={() => setSelection({ start: 0 })} />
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
