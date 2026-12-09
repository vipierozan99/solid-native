// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { TextInput, mask, type TextInputHandle } from "@vipierozan99/solid-native-core";
import { createUIValue } from "@vipierozan99/solid-native-animated";

const limit = createUIValue(12);
const length = createUIValue(0);
let input!: TextInputHandle;

<TextInput
  defaultValue=""
  // Control, on the UI thread, before the change is drawn.
  onChangeUI={(next, prev) => {
    "worklet";
    if (next.text.length > limit()) return prev; // refuse the keystroke
    length.set(next.text.length);                // a UI-thread counter, this frame
    return next.text.toUpperCase();              // rewrite; the cursor is kept
  }}
  // Observe, on JS: the text as control left it.
  onChangeText={setDraft}
  // Command, from JS.
  ref={(h) => (input = h)}
/>;

<TextInput onChangeUI={mask("(999) 999-9999")} />; // ready-made controllers

export {};
