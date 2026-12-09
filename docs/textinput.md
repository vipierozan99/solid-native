# TextInput: native-owned text, formatted on the UI thread

M4 (architecture §7). `TextInput` is in `@vipierozan99/solid-native-core` (`src/text-input.tsx`); `format`
runs on the UI thread that `@vipierozan99/solid-native-animated` provides. Built and checked on Android;
iOS isn't built.

A redesign is proposed below ("Proposed: control on the UI thread, commands from JS"): it
replaces `format` and the `selection` prop. What follows first is the API as built.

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

## Proposed: control on the UI thread, commands from JS

Not built. The props above are named by feature (`format`, `onChangeText`, `setText`,
`selection`), but what divides them is where they run, and so whether they can keep up with
the keyboard:

```
 ┌──────────────── in step with the keystroke ────────────────┐       ┌──── a frame or more late ────┐
 │  Android main thread                                       │       │  JS thread                   │
 │  ┌──────────────────┐  change event  ┌──────────────────┐  │ queue │  ┌────────────────────────┐  │
 │  │ EditText         │ ─────────────▶ │ UI runtime       │──┼──────▶│  │ Solid: signals, app    │  │
 │  │ (owns the text)  │ ◀───────────── │ (worklets)       │  │       │  │                        │  │
 │  └──────────────────┘  before draw   └──────────────────┘  │ ◀─────┼──│                        │  │
 └────────────────────────────────────────────────────────────┘ queue │  └────────────────────────┘  │
                                                                      └──────────────────────────────┘
```

| Today | Runs on | Can change the text? | Is really |
|---|---|---|---|
| `format` | UI, before the draw | Yes | A controller, but a narrow one: no previous text, no cursor |
| `onChangeText` | JS, later | No | An observer |
| `setText`, `clear` | JS, later | Yes, unless the user typed since | A command |
| `selection` prop | JS, later | The cursor, same rule | A command that looks like a prop |
| `defaultValue` | JS, once | At creation | The initial state |

Something that decides the text has to run in step with the keystroke. On the JS side it can
only be eventually consistent, which is RN's controlled `value`: it re-sends the text after
each keystroke, and native's event counter drops the answers that arrive after the user typed
again (dropped characters, cursor jumps, the raw text flashing before a mask). So the proposal
gives each side one role:

- **UI thread: control.** One worklet sees each change before it's drawn, and decides the text.
- **JS thread: observe and command.** JS hears what happened, and asks for writes, which can be
  refused. It never decides the text.

```
                 ┌─────────────────────── UI thread: control ───────────────────────┐
  keystroke ────▶│  onChangeUI(next, prev)  ─▶ undefined     accept                 │
  JS command ───▶│      (worklet)           ─▶ "text"        rewrite                │
                 │                          ─▶ { text, selection }  and place cursor│
                 │                          ─▶ prev          refuse                 │
                 │      │                                                           │
                 │      ▼ drawn this frame                                          │
                 └──────┬────────────────────────────────────────────────▲──────────┘
                        │ the result (async)                             │ a command (async,
                        ▼                                                │ guarded by eventCount)
                 ┌──────────────────── JS thread: observe, command ──────┴──────────┐
                 │  onChangeText(text)   handle.text   handle.setText / setSelection│
                 └──────────────────────────────────────────────────────────────────┘
```

### The proposed API

```tsx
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
```

- **`onChangeUI(next, prev)`.** `next` and `prev` are `{ text, selection }`. It returns
  `undefined` (accept), a string (the text; the cursor goes where `format`'s goes today), or
  `{ text, selection }` (both). Returning `prev` refuses the change. The worklet reads UI
  values, never JS signals, and it can set UI values (a counter, a "valid" flag) in the same
  frame. It must give the same result when run again on its own output. Read once, when the
  input is created, as `format` is.
- **JS writes go through control too.** `setText("abc")` reaches the worklet as a `next`, so
  whatever the controller enforces also holds for writes from JS (as `setText` goes through
  `format` today).
- **`onChangeText` gets what control left.** The UI side sends the result with the event, so
  JS doesn't run the controller again. Today `format` runs a second time on JS.
- **No UI runtime** (no @vipierozan99/solid-native-animated in the app): the worklet runs on JS, a frame
  late, as `format` does now. In that case control becomes correction, which the docs should
  say.

### `format` goes

Everything `format` did is `onChangeUI` returning a string:
`format={(t) => t.toUpperCase()}` becomes `onChangeUI={(n) => n.text.toUpperCase()}`. What
it gave on its own, a short way to write the common cases, comes back as ready-made
controllers that also place the cursor right: `mask("(999) 999-9999")`, `filter(/[0-9]/)`,
`upperCase`, `maxLength(n)`, and a way to chain them. A mask's separator can then be deleted,
which `format` can't allow. Two props that both decide the text would need an order between
them, so it's one prop.

### No `value`, and JS writes as an explicit effect

There's no `value` prop: not `value={signal()}`, which would be RN's race, and not
`value={uiValue}` either. A UI value can be set from JS (`x.set`), and that write would
bypass the event-count guard. Every write from JS is a command through the handle, and
keeping the text in step with JS state is an effect the app writes:

```tsx
const [draft, setDraft] = createSignal("");

<TextInput ref={(h) => (input = h)} onChangeText={setDraft} />;

// JS → native, visibly a command: asynchronous, and refused if the user typed since.
createEffect(
  () => draft(),
  (text) => input.setText(text),
);
```

- `setText` with the text the input already has does nothing. So the loop `onChangeText` →
  `setDraft` → effect → `setText` stops after one turn, and doesn't move the cursor.
- A refused write isn't an error: the user's typing wins, and the next `onChangeText` brings
  JS up to date. `setText` could return whether it was applied (a promise, or an
  `onWriteRefused`), for the rare app that cares.
- The `selection` prop goes the same way: `createEffect(() => sel(), (s) => input.setSelection(s.start, s.end))`.
- `defaultValue` stays: the text at creation, before there's anything to race with.

Most forms need neither: `onChangeText` into a signal, and `clear()` or `setText` from the
handlers that reset the form. The effect is for state that changes from outside the input
(a draft loaded from storage, an undo button).

### RN, mapped

| RN | Proposed |
|---|---|
| `value={v} onChangeText={setV}` | `onChangeText={setV}`, and an effect if JS changes `v` too |
| `value` that refuses a keystroke (not calling `setV`) | `onChangeUI` returning `prev` |
| Mask in `onChangeText` (flashes the raw text) | `onChangeUI={mask(…)}`, never flashes |
| `maxLength` | Stays a native prop; `maxLength(n)` for a limit that changes (a UI value) |
| `selection` prop | `setSelection` (in an effect, if it follows state) |
| `defaultValue` | Same |

### Open questions

- **Refusing a change: correct it, or never apply it?** Today `format` corrects: native applies
  the keystroke, and the worklet writes back in the same dispatch, before the draw. A refusal
  done the same way never shows on screen, but the keyboard sees the edit and then its undo:
  check autocorrect, suggestions and Gboard's composing (underlined) word. Android's
  `InputFilter` intercepts the edit before it's applied, which is closer to a veto, but it gets
  a range edit rather than the whole text. Prototype both.
- **The name.** `onChangeUI` fits the other `…UI` names, but it returns the text, which no
  `on…` handler does. `control` is the other candidate.
- **Composition.** While the keyboard composes a word (CJK input, Gboard's underline), should
  the controller run on each step, or only on the committed text?

### iOS

Not built. `textField:shouldChangeCharactersInRange:replacementString:` is a veto taken before
the edit, on the main thread, where the UI runtime also runs (as Reanimated's does on iOS). So
the controller fits iOS at least as well as Android, maybe with a real veto rather than a
correction. Unchecked: whether the worklet can be called from that delegate synchronously.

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
