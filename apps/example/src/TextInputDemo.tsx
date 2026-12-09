import { createSignal } from "solid-js";
import {
  chain,
  filter,
  mask,
  maxLength,
  ScrollView,
  Switch,
  Text,
  TextInput,
  upperCase,
  View,
  type KeyboardShouldPersistTaps,
  type TextInputHandle,
  type TextState,
  type WriteResult,
} from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue } from "@vipierozan99/solid-native-animated";
import { Button, Row, Section, styles, useScreenTop } from "./App";
import { createField } from "./textinput/field";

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

/** `"text" 2-4 (composing 0-3)`: a state as the labels show it. */
function describe(state: TextState): string {
  const { start, end } = state.selection;
  const composing = state.composing ? ` composing ${state.composing.start}-${state.composing.end}` : "";
  return `"${state.text}" ${start}-${end}${composing}`;
}

function describeWrite(result: WriteResult): string {
  return `${result.applied ? "applied" : "refused"} "${result.text}" ${result.selection.start}-${result.selection.end}`;
}

const OTP_SLOTS = [0, 1, 2, 3, 4, 5];

/** Blocks the JS thread for `ms`: what the UI thread does meanwhile doesn't wait for it. */
function blockJS(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Busy.
  }
}

function Label(props: { testID: string; children: unknown }) {
  return (
    <Text testID={props.testID} style={[styles.muted, { marginTop: 6 }]}>
      {props.children as string}
    </Text>
  );
}

/**
 * TextInput (docs/textinput.md): native owns the text; a controller (`onChangeUI`) decides it on
 * the UI thread before it's drawn; JS observes (`onChangeText`, the handle) and writes with
 * commands that native may refuse. Every behavior has a section here, checked by
 * e2e/textinput.e2e.ts. Launch with `--es screen textinput` (which also logs what the "Code" field
 * is drawn with: `adb logcat -s TextSampler`). The keyboard's composing word can be played with
 * the app's ImeDriver (`adb shell am broadcast -a com.solidexample.IME ...`, see ImeDriver.kt).
 */
export function TextInputDemo() {
  const top = useScreenTop();
  const MODES = ["handled", "always", "never"] as const;
  const [taps, setTaps] = createSignal<KeyboardShouldPersistTaps>("handled");
  const [pressCount, setPressCount] = createSignal(0);
  const [switched, setSwitched] = createSignal(false);
  const [dragDismiss, setDragDismiss] = createSignal(false);

  // Plain: no controller.
  let plainInput!: TextInputHandle;
  const [plain, setPlain] = createSignal("—");
  const [plainRead, setPlainRead] = createSignal("—");

  // Controllers.
  const [code, setCode] = createSignal("");
  const phoneMask = mask("(999) 999-9999");
  const [phone, setPhone] = createSignal("");
  const [limited, setLimited] = createSignal("");

  // An amount: digits fill in from the right, the cursor stays at the end, and the Pay button
  // dims on the UI thread when it's over the balance.
  const balance = createUIValue(50_000);
  const cents = createUIValue(0);
  const payable = createUIMemo(() => cents() > 0 && cents() <= balance());
  const payOpacity = createUIMemo(() => (payable() ? 1 : 0.35));
  let amountInput!: TextInputHandle;
  const [amount, setAmount] = createSignal("$0.00");
  const [amountRead, setAmountRead] = createSignal("—");

  // The keyboard's composing word.
  const [composeUpper, setComposeUpper] = createSignal("—");
  const [composeFilter, setComposeFilter] = createSignal("—");

  // JS writes.
  let nameInput!: TextInputHandle;
  const [name, setName] = createSignal("");
  const [events, setEvents] = createSignal<string[]>([]);
  const log = (event: string) => setEvents([...events().slice(-1), event]);
  const [writeResult, setWriteResult] = createSignal("—");
  const report = (pending: Promise<WriteResult>) => void pending.then((result) => setWriteResult(describeWrite(result)));

  // A field following a server value (a form library's, src/textinput/field.ts).
  const [server, setServer] = createSignal("Ada");
  const field = createField(server);
  const [saved, setSaved] = createSignal("—");

  // Password.
  const [hidden, setHidden] = createSignal(true);
  let passwordInput!: TextInputHandle;
  const [passwordRead, setPasswordRead] = createSignal("—");

  // One-time code: boxes drawn by the app, over one invisible input.
  const [otp, setOtp] = createSignal("");
  let otpInput!: TextInputHandle;
  const otpLength = createUIValue(0);
  const otpFocused = createUIValue(false);
  const otpCaret = OTP_SLOTS.map((i) => createUIMemo(() => (otpFocused() && otpLength() === i ? 1 : 0)));

  // Notes.
  let notes!: TextInputHandle;
  const [key, setKey] = createSignal("—");
  const [height, setHeight] = createSignal(0);
  const [selected, setSelected] = createSignal("—");

  return (
    <ScrollView
      keyboardShouldPersistTaps={taps()}
      keyboardDismissMode={dragDismiss() ? "on-drag" : "none"}
      style={{ flex: 1, backgroundColor: "#f6f7f9" }}
      contentContainerStyle={{ paddingTop: top, paddingHorizontal: 16, paddingBottom: 480 }}
    >
      <Text style={styles.title}>Text input</Text>

      <Section title="Plain: no controller; readText() reads the UI side now">
        <TextInput
          testID="plain"
          style={input}
          placeholder="Type anything"
          ref={(h) => (plainInput = h)}
          onChangeText={(text, info) => setPlain(`${text}${info.composing ? " (composing)" : ""}`)}
        />
        <Label testID="plain-js">JS sees: {plain()}</Label>
        <Row>
          <Button testID="plain-read" label="readText()" onPress={() => setPlainRead(describe(plainInput.readText()))} />
        </Row>
        <Label testID="plain-read-out">{plainRead()}</Label>
      </Section>

      <Section title="Code: chain(filter, upperCase, maxLength(12)), on the UI thread">
        <TextInput
          testID="formatted"
          style={input}
          placeholder="Type a-b-c 1 2 3"
          autoCorrect={false}
          autoCapitalize="characters"
          onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase, maxLength(12))}
          onChangeText={setCode}
        />
        <Label testID="codeJS">JS sees: {code() || "—"}</Label>
      </Section>

      <Section title={'Phone: mask("(999) 999-9999")'}>
        <TextInput testID="phone" style={input} placeholder="Phone number" keyboardType="phone-pad" onChangeUI={phoneMask} onChangeText={setPhone} />
        <Label testID="phone-js">
          {phone() || "—"} · digits {phoneMask.unmask(phone()) || "—"}
        </Label>
      </Section>

      <Section title="Amount: a custom controller; cursor kept at the end; Pay dims on the UI thread over $500.00">
        <TextInput
          testID="amount"
          style={input}
          keyboardType="number-pad"
          defaultValue="$0.00"
          ref={(h) => (amountInput = h)}
          onChangeUI={(next, prev) => {
            const end = { start: next.text.length };
            // A tap or a drag: the cursor goes back to the end.
            if (next.text === prev.text) return { selection: end };
            const digits = next.text.replace(/\D/g, "").replace(/^0+/, "");
            if (digits.length > 9) return prev;
            const value = Number(digits || "0");
            cents.set(value);
            const text = "$" + (value / 100).toFixed(2);
            return { text, selection: { start: text.length } };
          }}
          onChangeText={setAmount}
        />
        <Row>
          <View style={{ opacity: payOpacity, backgroundColor: "#2b6cb0", borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 }}>
            <Text testID="pay" style={{ color: "white", fontWeight: "600" }}>
              Pay {amount()}
            </Text>
          </View>
          <Button testID="amount-read" label="readText()" onPress={() => setAmountRead(describe(amountInput.readText()))} />
        </Row>
        <Label testID="amount-read-out">{amountRead()}</Label>
      </Section>

      <Section title="Limit: the controller returns prev past 5 characters (refuses the keystroke)">
        <TextInput
          testID="limited"
          style={input}
          placeholder="5 at most"
          autoCorrect={false}
          onChangeUI={(next, prev) => (next.text.length > 5 ? prev : undefined)}
          onChangeText={setLimited}
        />
        <Label testID="limited-js">JS sees: {limited() || "—"}</Label>
      </Section>

      <Section title="The keyboard's composing word: upperCase waits for it; filter ends it">
        <TextInput
          testID="compose-upper"
          style={input}
          placeholder="upperCase"
          onChangeUI={upperCase}
          onChangeText={(text, info) => setComposeUpper(`${text}${info.composing ? " (composing)" : ""}`)}
        />
        <Label testID="compose-upper-js">JS sees: {composeUpper()}</Label>
        <TextInput
          testID="compose-filter"
          style={[input, { marginTop: 10 }]}
          placeholder="filter(/[a-z]/)"
          onChangeUI={filter(/[a-z]/)}
          onChangeText={(text, info) => setComposeFilter(`${text}${info.composing ? " (composing)" : ""}`)}
        />
        <Label testID="compose-filter-js">JS sees: {composeFilter()}</Label>
      </Section>

      <Section title="Name: commands from JS, and their results">
        <TextInput
          testID="name"
          style={input}
          placeholder="Your name"
          autoCorrect={false}
          ref={(handle) => (nameInput = handle)}
          onChangeText={setName}
          onFocus={() => log("focused")}
          onBlur={() => log("blurred")}
          onSubmitEditing={() => log(`submitted "${nameInput.text}"`)}
        />
        <Label testID="nameJS">
          {name() ? `Hello, ${name()}` : "Type a name"} {events().length > 0 && `· ${events().join(", ")}`}
        </Label>
        <Row>
          <Button testID="fill" label="Set text" onPress={() => report(nameInput.setText("Ada Lovelace"))} />
          <Button
            testID="selectFirst"
            label="Select first word"
            onPress={() => {
              const space = nameInput.text.indexOf(" ");
              report(nameInput.setSelection(0, space < 0 ? nameInput.text.length : space));
            }}
          />
          <Button testID="clear" label="Clear" onPress={() => report(nameInput.clear())} />
        </Row>
        <Row>
          <Button testID="focus" label="Focus" onPress={() => nameInput.focus()} />
          <Button testID="blur" label="Blur" onPress={() => nameInput.blur()} />
          <Button
            testID="block-write"
            label="Block JS 2 s, then write"
            onPress={() => {
              // Type meanwhile: JS writes without having seen it, and native refuses.
              blockJS(2000);
              report(nameInput.setText("from JS"));
            }}
          />
        </Row>
        <Label testID="write-result">Last write: {writeResult()}</Label>
      </Section>

      <Section title="A field following the server (a form library's createField)">
        <TextInput testID="server-name" style={input} autoCorrect={false} {...field.props} />
        <Label testID="server-state">
          {`base "${field.base() ?? ""}" · text "${field.text()}" · ${field.dirty() ? "edited" : "clean"}`}
          {field.conflict() !== undefined ? ` · conflict "${field.conflict()}"` : ""}
        </Label>
        <Label testID="server-saved">Server has: {server()} · saved: {saved()}</Label>
        <Row>
          <Button testID="server-change" label="Server changes it" onPress={() => setServer(server() === "Grace" ? "Edsger" : "Grace")} />
          <Button
            testID="server-save"
            label="Save"
            onPress={() => {
              const value = field.text();
              field.sent();
              setSaved(value);
              // The server trims what it gets, after a round trip.
              setTimeout(() => setServer(value.trim()), 300);
            }}
          />
        </Row>
        <Row>
          <Button testID="server-accept" label="Take the server's" onPress={field.accept} />
          <Button testID="server-reset" label="Discard edit" onPress={field.reset} />
        </Row>
      </Section>

      <Section title="Password: show and hide keep the text and the cursor">
        <Row>
          <TextInput
            testID="password"
            style={[input, { flex: 1 }]}
            placeholder="Password"
            autoCorrect={false}
            secureTextEntry={hidden()}
            ref={(h) => (passwordInput = h)}
          />
          <Switch testID="show-password" value={!hidden()} onValueChange={(on) => setHidden(!on)} />
        </Row>
        <Row>
          <Button testID="password-read" label="readText()" onPress={() => setPasswordRead(describe(passwordInput.readText()))} />
        </Row>
        <Label testID="password-read-out">{passwordRead()}</Label>
      </Section>

      <Section title="One-time code: six boxes, one hidden input (keyboard, paste and SMS autofill still work)">
        <View style={{ height: 52 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {OTP_SLOTS.map((i) => (
              <View
                testID={`otp-box-${i}`}
                style={{
                  width: 44,
                  height: 52,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: otp().length > i ? "#2b6cb0" : "#cbd5e0",
                  backgroundColor: "white",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text testID={`otp-digit-${i}`} style={{ fontSize: 22, fontWeight: "600", color: "#111" }}>
                  {otp()[i] ?? ""}
                </Text>
                {/* Where the next digit goes: moved on the UI thread, in the keystroke's frame. */}
                <View style={{ position: "absolute", bottom: 8, width: 18, height: 2, backgroundColor: "#2b6cb0", opacity: otpCaret[i] }} />
              </View>
            ))}
          </View>
          {/* The real input, over the boxes and invisible: a tap on any box focuses it, a long
              press pastes, and the keyboard's SMS suggestion fills it. */}
          <TextInput
            testID="otp"
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, color: "transparent", backgroundColor: "transparent", fontSize: 1 }}
            keyboardType="number-pad"
            autoComplete="sms-otp"
            caretHidden
            selectionColor="transparent"
            underlineColorAndroid="transparent"
            ref={(h) => (otpInput = h)}
            onFocus={() => otpFocused.set(true)}
            onBlur={() => otpFocused.set(false)}
            onChangeUI={(next) => {
              // Digits only, 6 at most, and the cursor always after the last: the boxes fill
              // in order, whatever was tapped or pasted.
              const text = next.text.replace(/[^0-9]/g, "").slice(0, 6);
              otpLength.set(text.length);
              return { text, selection: { start: text.length } };
            }}
            onChangeText={(text) => {
              setOtp(text);
              if (text.length === 6) otpInput.blur();
            }}
          />
        </View>
        <Label testID="otp-js">{otp().length === 6 ? `Verifying ${otp()}…` : `Enter the code (${otp().length}/6)`}</Label>
        <Row>
          <Button testID="otp-clear" label="Clear" onPress={() =>
              // A JS write doesn't call onChangeText: its result says what's there.
              void otpInput.clear().then((result) => {
                setOtp(result.text);
                otpInput.focus();
              })
            } />
        </Row>
      </Section>

      <Section title="Notes: multiline, grows from 1 to 5 lines; key presses; setSelection">
        <TextInput
          testID="notes"
          style={{ ...box, minHeight: 48, maxHeight: 160, paddingVertical: 10, textAlignVertical: "top" }}
          multiline
          placeholder="Type a few lines"
          ref={(handle) => (notes = handle)}
          onKeyPress={(e) => setKey((e.nativeEvent as { key: string }).key)}
          onContentSizeChange={(e) => setHeight(Math.round((e.nativeEvent as { contentSize: { height: number } }).contentSize.height))}
          onSelectionChange={(e) => {
            const s = (e.nativeEvent as { selection: { start: number; end: number } }).selection;
            setSelected(s.start === s.end ? `cursor at ${s.start}` : `${s.start}–${s.end}`);
          }}
        />
        <Label testID="notesInfo">
          Key: {key()} · content height: {height()} dp · {selected()}
        </Label>
        <Row>
          <Button testID="selectAll" label="Select all" onPress={() => void notes.setSelection(0, notes.text.length)} />
          <Button testID="cursorStart" label="Cursor to start" onPress={() => void notes.setSelection(0)} />
        </Row>
      </Section>

      <Section title="Taps while the keyboard is up">
        <Row>
          <Button testID="taps" label={`Taps: ${taps()}`} onPress={() => setTaps(MODES[(MODES.indexOf(taps() as never) + 1) % MODES.length]!)} />
          <Button testID="count" label={`Pressed ${pressCount()}`} onPress={() => setPressCount(pressCount() + 1)} />
          <Switch testID="tapSwitch" value={switched()} onValueChange={setSwitched} />
        </Row>
        <Row>
          <Button testID="drag" label={`Drag: ${dragDismiss() ? "on-drag" : "none"}`} onPress={() => setDragDismiss(!dragDismiss())} />
          {/* Controllers go on: they run on the UI thread. */}
          <Button testID="block" label="Block JS 3 s" onPress={() => blockJS(3000)} />
        </Row>
      </Section>
    </ScrollView>
  );
}
