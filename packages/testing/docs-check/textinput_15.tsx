// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { TextInput, chain, filter, mask, upperCase, type TextInputHandle } from "@vipierozan99/solid-native-core";

let input!: TextInputHandle;
<TextInput
  defaultValue=""
  // Control, on the UI thread, before the change is drawn. A worklet (the Babel plugin adds
  // the directive to any inline `on…UI` prop).
  onChangeUI={(next, prev) => (next.text.length > 12 ? prev : next.text.toUpperCase())}
  // Observe, on JS: the text as the controller left it.
  onChangeText={(text, { composing }) => setCode(text)}
  // Command, from JS.
  ref={(handle) => (input = handle)}
/>;
<TextInput onChangeUI={mask("(999) 999-9999")} />;
<TextInput onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase)} autoCapitalize="characters" />;

const result = await input.setText("ABC"); // { applied, text, selection }
// also setSelection(start, end?), clear(), focus(), blur(),
// input.text, input.selection, input.composing, input.focused, input.readText()

export {};
