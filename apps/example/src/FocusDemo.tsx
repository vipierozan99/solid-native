import { createSignal, onCleanup, Show } from "solid-js";
import { Keyboard, Modal, Text, TextInput, View, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { Button, Row, styles, useScreenTop } from "./App";

/**
 * Focus that opens the keyboard (TODO.md, from dogfooding 0.0.1): `autoFocus` on a screen,
 * `autoFocus` in a Modal, and `focus()` from a Modal's `onShow`. The keyboard's state from
 * `Keyboard`'s events shows whether it came up. Launch with `--es screen focus`.
 */
export function FocusDemo() {
  const top = useScreenTop();
  const [keyboard, setKeyboard] = createSignal(Keyboard.isVisible() ? "shown" : "hidden");
  const shown = Keyboard.addListener("keyboardDidShow", () => setKeyboard("shown"));
  const hidden = Keyboard.addListener("keyboardDidHide", () => setKeyboard("hidden"));
  onCleanup(() => {
    shown.remove();
    hidden.remove();
  });
  const [plain, setPlain] = createSignal(false);
  const [modal, setModal] = createSignal<"auto" | "onShow" | null>(null);
  let input: TextInputHandle | undefined;
  const field = { height: 48, borderRadius: 8, paddingHorizontal: 12, backgroundColor: "#edf2f7", marginTop: 12 };

  return (
    <View style={{ flex: 1, padding: 16, paddingTop: top + 16, backgroundColor: "#f6f7f9" }}>
      <Text testID="keyboard-state" style={styles.sectionTitle}>{`keyboard ${keyboard()}`}</Text>
      <Row>
        <Button testID="open-plain" label="autoFocus here" onPress={() => setPlain(true)} />
        <Button testID="open-modal-auto" label="autoFocus in a Modal" onPress={() => setModal("auto")} />
        <Button testID="open-modal-show" label="focus() in onShow" onPress={() => setModal("onShow")} />
      </Row>
      <Show when={plain()}>
        <TextInput testID="plain-input" autoFocus placeholder="autoFocus" style={field} />
      </Show>
      <Modal
        visible={modal() !== null}
        animationType="slide"
        onRequestClose={() => setModal(null)}
        onShow={() => {
          if (modal() === "onShow") input?.focus();
        }}
      >
        <View style={{ flex: 1, padding: 16, paddingTop: top + 16 }}>
          <Text style={styles.sectionTitle}>{modal() === "auto" ? "autoFocus" : "focus() in onShow"}</Text>
          <TextInput
            testID="modal-input"
            autoFocus={modal() === "auto"}
            ref={(handle) => (input = handle)}
            placeholder="Code"
            style={field}
          />
          <Row>
            <Button testID="close-modal" label="Close" onPress={() => setModal(null)} />
          </Row>
        </View>
      </Modal>
    </View>
  );
}
