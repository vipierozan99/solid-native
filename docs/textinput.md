# TextInput: native-owned text, formatted on the UI thread

M4 (architecture §7). `TextInput` is in `@vipierozan99/solid-native-core` (`src/text-input.tsx`); `format`
runs on the UI thread that `@vipierozan99/solid-native-animated` provides. Built and checked on Android;
iOS isn't built.

## API

```tsx
import { TextInput, type TextInputHandle } from "@vipierozan99/solid-native-core";

let input!: TextInputHandle;
<TextInput
  defaultValue=""
  placeholder="Code"
  format={(text) => text.toUpperCase().replace(/[^A-Z0-9]/g, "")}
  onChangeText={setCode}
  ref={(handle) => (input = handle)}
/>;
input.setText("ABC"); // cursor at the end; setText(text, { start, end? }) places it
// also setSelection(start, end?), clear(), focus(), blur(), input.text, input.selection (a TextInputSelection)
```

- **Native owns the text.** There's no `value` prop: typing changes the text natively, JS reads
  it from `onChangeText` (and `handle.text`), and writes it with commands through the `ref`
  handle. RN's controlled input instead re-sends `value` after every keystroke and has native
  check it against an event counter. Here a write is a command that carries the last event
  count JS has seen, and native drops it if the user typed since, the same rule RN uses.
- **`format(text)`** is a worklet (the Babel plugin, `@vipierozan99/solid-native-animated/babel`, adds the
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
- **`autoFocus` and `focus()` bring the keyboard up, in a Modal too.** Android shows the
  keyboard for a focused input only once its window has focus, and a Modal's dialog gets it a
  moment after the input is attached (and after `onShow`): the input got the cursor, but the
  keyboard stayed down. RN has the same gap. Here a focus that asked for the keyboard asks again
  over the next 800 ms (`FOCUS_RETRIES` in `text-input.tsx`), until the keyboard is up or the
  input loses focus. The `focus` screen of the example and `e2e/focus.e2e.ts` check the three
  cases: autoFocus on a screen, autoFocus in a Modal, `focus()` in a Modal's `onShow`.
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
  (Android's cached spannable, once the input's state points at it), so no prop is needed;
  `onContentSizeChange` (`nativeEvent.contentSize`) follows it from JS. RN relays it out
  through a state update that waits for the JS thread's event beat, a frame or more after the
  keystroke: the new line is first drawn at the old height, scrolling the text up a line, and
  the next frame grows the field and scrolls it back, a visible flicker. So a multiline
  `TextInput` also has a UI-thread change handler that asks the applier to lay it out again
  (`relayout`): an empty layout update returned from the backend's next frame callback, which
  commits before that frame is drawn. Cloning a measured node dirties its measurement, so the
  input measures its text again. It can't be done in the change event itself: the cached
  spannable is updated after the change listeners run. Needs `@vipierozan99/solid-native-animated`, like
  `format`; without it, the growth is RN's.
- **The raw text is never drawn.** Typing `a-b-c1x2y3z` (adb's key events, several per frame)
  drew `A`, `ABC1X`, `ABC1X2Y3Z`; in release, `x-y-z9-q.w` then `e-r-t` drew `X`, `XY`,
  `XYZ`, `XYZ9`, `XYZ9Q`, `XYZ9QW`, `XYZ9QWERT`. Before the entry imported
  `@vipierozan99/solid-native-animated`, the screen had no UI thread, and the same check drew `a` and
  `a-b-c` before `ABC1`: the JS fallback, a frame late.
- **With JS blocked for 3 s**, typing `q-w` drew `…Q`, `…QW` at once, while the JS label
  still showed the text from before the block; it caught up after.
- **Cursor:** typing `-k` then `j` three characters from the end gave `…3KJZQ` (the 12-character
  limit dropped the last `W`): each went in at the cursor, and the cursor stayed after it.
- **Phone mask:** `5551234567` shows `(555) 123-4567`; JS sees the same text.
- **Commands:** Set text, Select first word (the selection shows), Clear (the placeholder shows),
  Focus and Blur work; Enter submits (`onSubmitEditing`), then blurs.
- **Notes (multiline):** three typed lines grew the field from 46 to 90 dp of content, with
  `onKeyPress` and the cursor position reported to JS. With RN's relayout only, the sampler
  (which also logs the field's height, lines and scroll at draw time) showed each new line
  drawn first at the old height with the text scrolled up a line (`h=181 lines=3
  scrollY=54`), then grown (`h=238 lines=3 scrollY=0`) a frame later. With `relayout`, every
  new line is drawn at its new height in the same frame (`h=181 lines=2`, `h=238 lines=3`, ...,
  never scrolled) up to the 160 dp `maxHeight`, where it scrolls as it should; deleting lines
  shrinks it the same way. With JS blocked, three new lines grew it at once while the JS
  readout still showed the old content height. The `selection` prop's "Select
  all" selected 0–33 and "Cursor to start" put the cursor at 0, both shown on screen.

## Not built yet

- iOS: `RCTSinglelineTextInputView` / `RCTMultilineTextInputView` are chosen there, but the
  command path (`schedulerDidDispatchCommand` from the main thread) and the event's thread are
  unchecked.
- The first growth of an input whose state doesn't point at the cached spannable yet (only
  the first change, before RN's state update has been applied) is RN's.
- `relayout` adds the input to the backend's registry with no props; like other bound nodes,
  it stays there until the registry is emptied, and the registry's commit hook clones it on
  each JS commit.
- `inputAccessoryView` (iOS only in RN).
- `format` returning a selection, for masks that need the cursor elsewhere.
