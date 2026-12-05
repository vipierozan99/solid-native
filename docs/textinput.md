# TextInput: native-owned text, formatted on the UI thread

M4 (architecture §7). `TextInput` is in `@solid-native/core` (`src/text-input.tsx`); `format`
runs on the UI thread that `@solid-native/animated` provides. Built and checked on Android;
iOS isn't built.

## API

```tsx
import { TextInput, type TextInputHandle } from "@solid-native/core";

let input!: TextInputHandle;
<TextInput
  defaultValue=""
  placeholder="Code"
  format={(text) => text.toUpperCase().replace(/[^A-Z0-9]/g, "")}
  onChangeText={setCode}
  ref={(handle) => (input = handle)}
/>;
input.setText("ABC"); // also setSelection(start, end?), clear(), focus(), blur(), input.text, input.selection
```

- **Native owns the text.** There's no `value` prop: typing changes the text natively, JS reads
  it from `onChangeText` (and `handle.text`), and writes it with commands through the `ref`
  handle. RN's controlled input instead re-sends `value` after every keystroke and has native
  check it against an event counter. Here a write is a command that carries the last event
  count JS has seen, and native drops it if the user typed since, the same rule RN uses.
- **`format(text)`** is a worklet (the Babel plugin, `@solid-native/animated/babel`, adds the
  directive to a function written inline as `format` on core's `TextInput`). It gets the whole
  text after each change and returns the text to show. It must be pure and give the same
  result when run on its own output. It runs on the UI thread, in the change event's dispatch,
  and runs again on JS for `onChangeText`, so the text JS sees is the formatted one. The
  cursor goes to `format(text before the cursor).length`: right for filters, case changes and
  masks typed at the end. A mask's separator can't be deleted on its own, since the formatter
  puts it back.
- Other props go to native as RN's: `placeholder`, `placeholderTextColor`, `editable`,
  `multiline`, `maxLength`, `secureTextEntry`, `autoCapitalize`, `autoCorrect`, `autoFocus`,
  `keyboardType`, `returnKeyType`, `onFocus`, `onBlur`, `onSubmitEditing`, `onEndEditing`,
  `onSelectionChange`, `style`. A JS write (`setText`) doesn't call `onChangeText`, as in RN.
- `format` is read once, when the input is created.
- **`selection={{ start, end? }}`** sets the selection when its value changes (and once the
  input exists, if given at creation), through the same command as `setSelection`. It isn't
  held: the user moves the cursor freely afterwards, and the prop only acts again when it
  changes. A new object with the same value does nothing. `handle.selection` is the last
  selection JS has seen, from change events (the cursor where `format` put it), selection
  events and writes. Selection events, a JS event per cursor move, are only turned on with
  `onSelectionChange` or `selection`.
- **`onKeyPress`** gets `nativeEvent.key`: the character, `Backspace` or `Enter`, before the
  text changes. Android reports keys from the soft keyboard only (RN's `InputConnection`
  wrapper), not hardware keys.
- **Growing multiline.** A `multiline` input without a fixed `height` grows with its text,
  between `minHeight` and `maxHeight`, then scrolls. Fabric measures it from the native text
  (the state `ReactEditText` updates on each change), so no prop is needed;
  `onContentSizeChange` (`nativeEvent.contentSize`) follows it from JS. The growth waits for the
  JS thread, as in RN: Fabric applies native state updates through the JS thread's event
  beat, so while JS is busy the field scrolls inside its old height, then grows.

## How it works

On Android, `ReactEditText`'s `TextWatcher` dispatches `topChange` (text, event count,
selection) from `onTextChanged`, on the main thread, while the edit is being applied. The text
can't be changed from there (Android forbids it in `onTextChanged`), and it doesn't need to be:
it's drawn at the next frame.

1. `TextInput` passes `format` as an `onChangeUI` handler. The UIManager listener of
   `@solid-native/animated` (`cpp/SolidUIModule.cpp`, as for `onScrollUI`) runs it on the UI
   runtime, synchronously, in the event's dispatch.
2. If the formatted text differs, the handler calls `__solidUI.setText`, and the applier sends
   the input's `setTextAndSelection` command (event count, text, cursor). `UIManager::dispatchCommand`
   can't be used: it goes through the JS thread's runtime scheduler, which runs it at the end
   of a JS task, so a busy JS thread would hold it. The applier calls what the scheduler
   would, the scheduler delegate's `schedulerDidDispatchCommand`. On Android that's
   `FabricUIManager.dispatchCommand`, which may be called from any thread and queues the
   command. It runs in the next frame's mount step (a Choreographer frame callback, before the
   frame's traversal draws). So the frame after the keystroke is drawn with the formatted text.
3. Setting text from a command turns off the watcher (`disableTextDiffing`), so the write
   makes no second change event. JS gets the raw event, as before, and applies `format` itself.

Without `@solid-native/animated` loaded, `onChangeUI` has no UI thread to go to. `TextInput`
then formats on JS and sends the command from there, after the raw text has been drawn (it
warns in dev). Metro's inline requires load the package only when something from it is first
used, so the app imports it in its entry (`apps/example/index.js`; docs/animated.md, Setup).

## Checked on the emulator

Demo: `--es screen textinput` (`apps/example/src/TextInputDemo.tsx`, also in the playground
menu). With that screen, `TextSampler` (`apps/example/android/.../TextSampler.kt`) logs the
"Code" field's text right before each draw whenever it changes.

- **The raw text is never drawn.** Typing `a-b-c1x2y3z` (adb's key events, several per frame)
  drew `A`, `ABC1X`, `ABC1X2Y3Z`; in release, `x-y-z9-q.w` then `e-r-t` drew `X`, `XY`,
  `XYZ`, `XYZ9`, `XYZ9Q`, `XYZ9QW`, `XYZ9QWERT`. Before the entry imported
  `@solid-native/animated`, the screen had no UI thread, and the same check drew `a` and
  `a-b-c` before `ABC1`: the JS fallback, a frame late.
- **With JS blocked for 3 s**, typing `q-w` drew `…Q`, `…QW` at once, while the JS label
  still showed the text from before the block; it caught up after.
- **Cursor:** typing `-k` then `j` three characters from the end gave `…3KJZQ` (the 12-character
  limit dropped the last `W`): each went in at the cursor, and the cursor stayed after it.
- **Phone mask:** `5551234567` shows `(555) 123-4567`; JS sees the same text.
- **Commands:** Set text, Select first word (the selection shows), Clear (the placeholder shows),
  Focus and Blur work; Enter submits (`onSubmitEditing`), then blurs.
- **Notes (multiline):** three typed lines grew the field from 46 to 90 dp of content, with
  `onKeyPress` and the cursor position reported to JS. Four more lines typed while JS was
  blocked scrolled inside the three-line field; after the block it grew to its 160 dp
  `maxHeight` (176 dp of content) and scrolled inside that. The `selection` prop's "Select
  all" selected 0–33 and "Cursor to start" put the cursor at 0, both shown on screen.

## Not built yet

- iOS: `RCTSinglelineTextInputView` / `RCTMultilineTextInputView` are chosen there, but the
  command path (`schedulerDidDispatchCommand` from the main thread) and the event's thread are
  unchecked.
- Growing a multiline input while JS is busy: the UI thread could commit the input's state
  update itself, as the applier commits layout props, instead of waiting for the event beat.
- `inputAccessoryView` (iOS only in RN).
- `format` returning a selection, for masks that need the cursor elsewhere.
