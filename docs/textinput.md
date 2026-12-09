# TextInput: native owns the text, a controller on the UI thread decides it

M4 (architecture §7). `TextInput` and its ready-made controllers are in
`@vipierozan99/solid-native-core` (`src/text-input.tsx`, `src/text-control.ts`, and an Android
library, `android/`, for the writes). The controller runs on the UI thread that
`@vipierozan99/solid-native-animated` provides. Built and checked on Android (December 2026);
iOS isn't built.

The design, and why, is in "Design: control on the UI thread, commands from JS" below. It
replaced `format` and the `selection` prop. This section is the API as built and what was
checked on a device.

## API

```tsx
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
```

- **Native owns the text.** No `value` prop: typing changes the text natively; a controller
  (`onChangeUI`) decides it on the UI thread, in the keystroke's own main-thread task, before
  it's drawn; JS observes (`onChangeText`, the handle) and writes with commands that can be
  refused.
- **`onChangeUI(next, prev, info)`**, a `TextControl`. `next` and `prev` are
  `{ text, selection, composing }`; `info.source` is `"keyboard"` (a keystroke, a cursor move)
  or `"js"` (a write through the handle). It returns nothing (accept), a string (that text,
  the cursor carried over), `{ text?, selection? }` (placed exactly), or `prev` (refuse). Read
  once, when the input is created: one that changes with the app (a mask for the country
  picked) reads a UI value inside, as `maxLength(() => limit.value)` does. Cursor moves without a text change reach it too, so it can
  keep the cursor out of a prefix or at the end of an amount.
- **Ready-made controllers**, all worklets: `filter(re)` keeps the characters that match
  (tested whole: an emoji is one); `upperCase` waits for the keyboard's composing word;
  `maxLength(n | () => n)` drops what goes over (`n` may be a UI value, counted in UTF-16
  units as RN's prop does, never cutting an emoji in half); `mask("(999) 999-9999")` (`9` a
  digit, `a` a letter, `*` either) places the cursor by slots, keeps a selection (select all,
  a drag of its handles), lets Backspace over a separator delete the digit before it, drops a
  leading country code (`+1 ...`) when the number wouldn't fit with it, and has
  `.unmask(text)`; `chain(...)` runs them in order. `carryCursor` is
  exported for controllers of one's own.
- **`onChangeText(text, { composing, source })`** gets what the controller left, once per
  real change (a cursor move or a refused keystroke isn't one). `source` is `"keyboard"`; a
  JS write doesn't call it, as in RN.
- **The handle.** `text`, `selection`, `composing`: as of the last change JS has seen (events
  reach JS in order, so in any event handler they have every keystroke before it).
  `readText()`: the UI side's state now, synchronously, under the UI runtime's lock, for code
  no event started (a server response, a timer). `focused` (`isFocused()`, as RN's ref).
- **Writes: `setText(text, selection?)`, `setSelection(start, end?)`, `clear()`** return a
  promise of `{ applied, text, selection }`. A write goes through the controller (with
  `source: "js"`), then to native as a main-thread task of its own. It carries the event
  count JS had last seen (RN's rule): if the user typed something JS hadn't seen, it's
  refused (`applied: false`), on the UI side or in native, and the typing stays. Without a
  selection: with focus, the cursor carried over (kept at the end if it was there); without,
  the end. The same text and selection as now does nothing and resolves `applied`. A write
  ends the keyboard's word in progress.
- **The composing word.** `next.composing` is read from the `Editable`'s composing spans in
  the change's own task. When the controller's result changes the text while a word is
  composing, the input ends the word (`removeComposingSpans`, then `restartInput`), so the
  keyboard doesn't write its word back over the result. When the keyboard ends a word without
  changing it (`finishComposingText`: a tap elsewhere), no change event comes; core's Android
  library watches the spans and sends the input a `topComposingEnd`, so the controller runs
  with the finished word (`upperCase` capitalizes it) and `onChangeText` hears it's done.
- **`ref` takes an array** (`ref={[mine, theirs]}`): a form library's field and the app can
  both hold the handle.
- **The UI runtime is core's** (docs/ui-layer-plan.md): every app has it, so the controller
  always runs on the UI thread. Before an input's first commit, a write is its starting text
  (through the controller, on JS).
- Other props go to native as RN's: `placeholder`, `placeholderTextColor`, `editable`,
  `multiline`, `maxLength`, `secureTextEntry`, `autoCapitalize`, `autoCorrect`,
  `autoComplete`, `autoFocus`, `keyboardType`, `returnKeyType`, `submitBehavior`, `onFocus`, `onBlur`,
  `onSubmitEditing`, `onEndEditing`, `onSelectionChange`, `onKeyPress`,
  `onContentSizeChange`, `style`.
- **`autoFocus` and `focus()` bring the keyboard up, in a Modal too.** Android shows the
  keyboard for a focused input only once its window has focus, and a Modal's dialog gets it a
  moment after the input is attached (and after `onShow`): the input got the cursor, but the
  keyboard stayed down. RN has the same gap. Here a focus that asked for the keyboard asks again
  over the next 800 ms (`FOCUS_RETRIES` in `text-input.tsx`), until the keyboard is up or the
  input loses focus. The `focus` screen of the example and `e2e/focus.e2e.ts` check the three
  cases: autoFocus on a screen, autoFocus in a Modal, `focus()` in a Modal's `onShow`.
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
  spannable is updated after the change listeners run. Needs `@vipierozan99/solid-native-animated`;
  without it, the growth is RN's.

### How it's wired

- **Reads.** React Native's change event reaches the UI runtime synchronously, in the task of
  the `TextWatcher` that saw the edit (the event listener core's UI-thread layer installs). The
  UI side keeps each input's state there (`globalThis.__solidTextInputs`, by tag): text,
  selection, composing range, the last event count. `readText()` reads it with `runOnUISync`.
- **Writes.** `__solidUI.writeText` (C++, core's `SolidCoreModule.cpp`) calls core's Kotlin
  `SolidTextInputs.write` through JNI. That resolves the `ReactEditText`, checks
  `canUpdateWithEventCount`, ends the composing word if asked, and runs RN's own
  `setTextAndSelection` command on the view (no change event: RN disables diffing for it), so
  it returns whether native took it. A controller's correction of a keystroke goes in two
  parts. Its text is set inside the change, from a `TextWatcher`'s `afterTextChanged` (core's,
  on the input's text): Android's undo history merges an edit made inside a text watcher into
  the change, as it does for a formatter, so one undo takes back the keystroke and its
  correction. Its selection is posted to the front of the main thread's queue
  (`postAtFrontOfQueue`): the keyboard sets the cursor after its own replace, from where its
  edit was. Both happen before the next frame is drawn. A correction that ends a composing word
  or empties the text is posted whole (the keyboard sets its composing span after the
  watchers too, and RN gives an empty text a new Editable). A JS write runs in its own task
  (`runOnUIAsync`).
- **Watching the text.** Core watches an input from when the UI side first reads its
  composing range: on focus (an `onFocusUI` handler), before the first keystroke. A
  `SpanWatcher` on the text sees the composing word (once per Editable). A `TextWatcher` on
  the view (once per view: an autofill's or an accessibility service's `setText` makes a new
  Editable, and the view's listeners carry over) sets corrections at the end of a change, and
  marks the input busy while a change runs: the selection events inside one aren't the
  user's. A `setText`'s new Editable has its cursor at 0 before the change event comes; taken
  as a cursor move, a controller refusing that text put the cursor there.
- **Selection events** are turned on natively (without a JS handler, no JS event per move),
  and reach the controller on the UI thread. The selection event of a keystroke, and those
  during a write, are skipped (the change handler and the write account for them).
- **Autolinking.** Core has a `react-native.config.js` and an Android library
  (`dev.solidnative.core.SolidCorePackage`) that autolinking adds. Without it (core's Kotlin
  missing), `writeText` falls back to RN's command through the UI manager, and `applied` is a
  guess.

### Checked on a device

The example's `textinput` screen (`src/TextInputDemo.tsx`) has a section per behavior, and
`e2e/textinput.e2e.ts` checks each on the emulator (API 36, Gboard). The keyboard's
composing word is played by the app's `ImeDriver` (debug builds: a broadcast receiver that
calls `setComposingText` / `commitText` on the focused input's `InputConnection`) and native's
text is read with `uiautomator`. All 14 pass:

- **A controller's rewrite is never drawn raw.** `chain(filter, upperCase, maxLength(12))`:
  typing `a-b-c1x2y3z` as adb key events (several per frame) drew `A`, `AB`, `ABC1X2Y3Z`
  (`TextSampler` logs each draw); then `qwertyuiop` stopped at `ABC1X2Y3ZQWE`.
- **With JS blocked for 3 s**, typing `q-w` gave native `QW` before JS was back; JS caught up
  after.
- **Mask:** `5551234567` gives `(555) 123-4567`; four Backspaces give `(555) 123` (the
  trailing separator goes with its digit).
- **Refusing** past 5 characters: `abcdefgh` leaves `abcde` in native and in JS.
- **A custom controller keeping the cursor at the end** (an amount, `$123.45`): a tap at the
  field's left edge left the cursor at 7, and the next digit made `$1234.56`.
- **The composing word.** `upperCase`: composing `ab` stays `ab` (underlined, `composing
  0–2`) and JS hears `(composing)`; committing `abc` gives `ABC`. `filter(/[a-z]/)`: composing
  `ab1` gives `ab` with the word ended; the keyboard's next word `c` composes after it
  (`abc`, `composing 2–3`), not over it.
- **JS writes:** `setText("Ada Lovelace")` → `applied`, cursor at 12; `setSelection(0, 3)` →
  `applied 0–3`; `clear()` → `applied "" 0–0`.
- **A refused JS write:** JS blocked for 2 s, then `setText("from JS")`; `zz` typed meanwhile.
  The write came back `refused "zz" 2–2`, and native kept `zz`.
- **`readText()`** after typing `hello`: `"hello" 5–5`.
- **A form library's field** (`src/textinput/field.ts`, on these primitives): a server change
  goes into a clean field; with the field edited, the next one is a conflict and the edit
  stays; "take the server's" writes it; a save with a trailing space comes back trimmed from
  the server and goes in.
- **Showing a password** keeps the text and the cursor (`"secret" 6–6` before and after).
- **One-time code, six boxes over one hidden input:** a tap on the third box focuses the
  input; `12a3` fills `1 2 3`; a tap on the first box doesn't move the cursor, and `45678`
  fills the rest (`123456`, the 7th and 8th dropped); "Clear" empties it.
- **A word the keyboard ends without a change:** composing `de` after `ABC`, then
  `finishComposingText`, gives `ABCDE`, and JS sees it.
- **The mask, edited as people do:** a 9 typed after the area code of `(555) 123-4567` gives
  `(555) 912-3456` with the cursor after the 9; select all stays a selection; a paste of
  `555.987.6543` over it gives `(555) 987-6543`; a paste of `+1 (555) 246-8013` over that gives
  `(555) 246-8013`; Backspace in the middle, and over a
  separator, take the digit before the cursor.
- **The keyboard's batch edits:** autocorrect replaces a word in one batch (delete it, commit
  the correction): `ab1` corrected to `xyz ` gives `XYZ` in the code field. Split over several
  turns, as the keyboard's messages arrive, the mask rewrote the text between the delete and
  the commit, and the commit still landed right (`(555) 123-9999`). Taking up a word already
  there (`setComposingRegion`) and composing over it gives the controller's result too.
- **Not the keyboard:** a paste (the menu's Paste), an autofill (`autofill()`) and an
  accessibility service's `ACTION_SET_TEXT` go through the controller: a pasted SMS text
  (`Your code is 482-913. …`) fills the one-time code `482913`; an autofill fills it as well;
  text over the 5-character limit from an accessibility service is refused, the cursor
  staying where it was.
- **Undo** (`android.R.id.undo`: Ctrl+Z, a keyboard's undo key): after typing `5551234` into
  the mask, one undo empties it, as in an input without a controller; after `abc` in the
  `upperCase` field, undo goes back to empty.
- **Emoji** over the 5-character limit is refused whole (`ab😀` stays when a second one
  would make 6 units).
- **Multiline:** `setSelection(0, 7)` and `setSelection(0)` reach native (`0–7`, `cursor at
  0`).

From before the redesign, and unchanged by it: three typed lines grew the multiline field in
the frame of the keystroke (with RN's relayout only, each new line was first drawn at the old
height, `h=181 lines=3 scrollY=54`, then grown a frame later); with JS blocked, it grew at
once.

**Found with these checks, and fixed:** `mask` collapsed any selection to a cursor (select
all, a drag of the handles didn't stay); `mask` put the cursor at 0 when more was before it
than it has slots (a paste over a full field); `maxLength` could keep half an emoji;
`filter` tested UTF-16 units, so a filter allowing emoji dropped them; and undo never got
past a controller's correction, which was then an edit of its own (an undo brought back
what the controller rewrote, and the controller rewrote it again). Taking the undo filter
out of the text for a correction made it worse: the history's positions no longer matched
the text, and undo in the mask gave a wrong number (`(555) 14`). Then: a controller refusing an autofill's
or an accessibility service's text put the cursor at 0 (that `setText`'s cursor move, inside
the change, was taken as the user's; now the input is busy during a change); and a mask took
a pasted country code as the number's first digit (`+1 (555) 123-4567` gave
`(155) 512-3456`).

**Gboard's suggestions**, tapped on its keys (not adb key events). Gboard 15.1 on this
emulator doesn't compose, with or without the emulator's hardware keyboard (`hw.keyboard` yes
and no both checked): it commits each letter and keeps the word in its own state, and a stock
Contacts field shows the same (no underline). Within that:

- `upperCase` rewrote `helo` to `HELO` while Gboard's strip offered `helo` / `hello`; picking
  `hello` gave `HELLO ` (Gboard replaced the word it knew, no doubled letters), and typing on
  gave `HELLO F`.
- The 5-character limit refused the suggestion `hello ` (6 characters): the field stayed
  `hel`, and typing `p` gave `help`, with `help` in the strip: Gboard took the refusal.
- Autocorrect: `teh` + space gave `THE ` under `upperCase`, and `the` under the
  `filter(/[a-z]/)` (the space dropped); typing on gave `thecat`. Nothing doubled.
- Unchecked: the same with a keyboard that composes (a phone's Gboard, Samsung's keyboard,
  SwiftKey), where a refusal or rewrite under the underlined word is the risky case; the
  `ImeDriver` tests cover it with composing played directly. To do, on a phone (Not built
  yet, below).

**Found while checking.** A real keyboard ends a composing word it didn't start: Gboard's
own connection calls `finishComposingText` about 6 ms after another one composes (the voice
keyboard does too), so the `ImeDriver` plays a whole sequence in one broadcast. The test agent counts text-input events (`topChange`, `topFocus`, ...) as inputs
for `idle()`. And with Android 15's edge-to-edge, `adjustResize` doesn't move the page for the
keyboard: a focused input low on the page stays under it (`KeyboardAvoidingView` is the app's
tool for that); the e2e driver's `reveal` scrolls above the keyboard (a `keyboard` test
probe).

## Design: control on the UI thread, commands from JS

Written before it was built, and kept as the reasoning; "As built" at the end of the section
says where the build differs. The props it replaced were named by feature (`format`,
`onChangeText`, `setText`, `selection`), but what divides them is where they run, and so
whether they can keep up with the keyboard:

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

| Before | Runs on | Can change the text? | Is really |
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

### The API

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

- **`onChangeUI(next, prev, info)`.** `next` and `prev` are `{ text, selection, composing }`.
  It returns nothing (accept), a string (the text), `{ text?, selection? }`, or `prev`
  (refuse). Where the cursor goes, and what happens to the keyboard's word in progress, is in
  the next section. The worklet reads UI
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
  say. (Later gone: core has the UI runtime, docs/ui-layer-plan.md.)

### Cursor, selection and the composing word

```ts
interface TextState {
  text: string;
  /** start === end: a cursor. */
  selection: { start: number; end: number };
  /** The keyboard's word in progress (underlined), or null. */
  composing: { start: number; end: number } | null;
}

type Control = (
  next: TextState,
  prev: TextState,
  info: { source: "keyboard" | "js" | "native" }, // js: setText, setSelection, clear; native: autofill, paste
) => void | string | { text?: string; selection?: { start: number; end?: number } };
```

**The cursor.**

- Nothing returned: the text and cursor stay as typed.
- A string: the cursor is carried over from `next` to the result.
  - If the result has the same length as `next.text` (a case change), the cursor keeps its
    index.
  - Otherwise the two are compared: the unchanged start and the unchanged end are found. A
    cursor in the unchanged start keeps its index, one in the unchanged end keeps its distance
    from the end, and one in the changed middle goes to the end of what replaced it.
  - So a filter that drops a character typed mid-text leaves the cursor where the character
    would have been. That covers what `format`'s rule did, without running the controller on a
    prefix of the text (which means nothing for a controller that looks at `prev`).
- `{ text, selection }`: placed exactly. `{ selection }` alone moves the cursor and keeps the
  text.
- `mask` places the cursor itself: it counts the slots filled before the cursor and puts the
  cursor after that many slots. Typing in the middle of a phone number, or deleting a digit,
  keeps it where it was. Backspace over a separator (`)`, `-`) deletes the digit before it
  (the mask sees `prev` and knows only a separator went), so separators can't trap the cursor.

**The selection.** Moves without a text change (a tap, a drag, the keyboard's arrow keys)
reach the controller too, with `next.text === prev.text`. On the UI thread they cost nothing
on JS, so it can keep the cursor out of a fixed prefix (`+1 `), or keep it at the end of an
amount. JS gets them only with `onSelectionChange`, as now. `setSelection` from JS reaches the
controller as well (`info.source === "js"`).

**The composing word.** Android keyboards keep a composing range: the underlined word that
suggestions and autocorrect may still replace, and the Latin letters of a pinyin or kana word
before they're converted. Inside it, the text is the keyboard's draft, and the keyboard
assumes it knows what's there.

- The controller sees every composing step, and `next.composing` says where the word is.
- If the controller's result changes the text inside the composing range (or refuses a change
  to it), the input ends the composition first: the word is committed as it stands, and the
  keyboard is told the text changed (`restartInput`). Otherwise the keyboard writes its word
  back over the result: that's the doubled letters RN apps get on some Android keyboards when
  `onChangeText` upper-cases the text. The cost is that the suggestions for that word reset.
- So a controller that only cares about finished words returns early while one is composing:
  `if (next.composing) return;`. The raw word shows underlined until it's done. A search
  field, a tag list, a profanity filter can do this.
- One that must never show some text doesn't wait: a filter drops a forbidden character at
  once, which ends the composition. With `keyboardType="number-pad"` or `autoCorrect={false}`
  there's usually no composition, and nothing to end.
- The ready-made controllers choose for you: `filter`, `mask` and `maxLength` act at once;
  `upperCase` waits for the word, and its docs say to pair it with
  `autoCapitalize="characters"`, so the keyboard composes in capitals already.
- **CJK input.** Pinyin and kana are typed as Latin letters and converted on commit. A
  controller that rewrites on every step (a filter to `[A-Z]`) breaks them, so everything
  written for text that may be Chinese or Japanese should check `next.composing`.
- **JS writes end the composition.** `setText` from JS replaces the keyboard's draft, so it
  always commits the word first. A JS write can't keep a composing range, since it doesn't
  know the IME's state.
- **JS sees it too.** `onChangeText(text, { composing })` and `handle.composing`, so a search
  that queries a server skips the half-typed pinyin.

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

- `setText` with the text and selection the input already has does nothing (without a
  selection: with the text it has). So the loop `onChangeText` → `setDraft` → effect →
  `setText` stops after one turn, and doesn't move the cursor.
- A refused write isn't an error: the user's typing wins, and the next `onChangeText` brings
  JS up to date. `setText` could return whether it was applied (a promise, or an
  `onWriteRefused`), for the rare app that cares.
- The `selection` prop goes the same way: `createEffect(() => sel(), (s) => input.setSelection(s.start, s.end))`.
- `defaultValue` stays: the text at creation, before there's anything to race with.

Most forms need neither: `onChangeText` into a signal, and `clear()` or `setText` from the
handlers that reset the form. The effect is for state that changes from outside the input
(a draft loaded from storage, an undo button).

### Examples, simplest first

**1. A login form: no control.** Most inputs need none. JS only observes, as with RN's
uncontrolled inputs.

```tsx
function Login() {
  const [email, setEmail] = createSignal("");
  const [password, setPassword] = createSignal("");
  let passwordInput!: TextInputHandle;
  return (
    <View>
      <TextInput
        placeholder="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        returnKeyType="next"
        // Submit without losing focus: the keyboard stays up as focus moves on.
        submitBehavior="submit"
        onChangeText={setEmail}
        onSubmitEditing={() => passwordInput.focus()}
      />
      <TextInput
        ref={(h) => (passwordInput = h)}
        placeholder="Password"
        secureTextEntry
        returnKeyType="go"
        onChangeText={setPassword}
        onSubmitEditing={() => signIn(email(), password())}
      />
    </View>
  );
}
```

**2. A coupon code: ready-made controllers.** What `format` did, chained. Never shows a
lowercase or forbidden character; with autocorrect off there's no composing word to end.

```tsx
<TextInput
  autoCapitalize="characters"
  autoCorrect={false}
  onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase, maxLength(12))}
  onChangeText={setCode}
/>
```

**3. A phone number: a mask.** The mask keeps the cursor among the digits and lets Backspace
go through separators. JS gets the formatted text; the mask gives the digits back. A pasted
or autofilled `+1 (555) 123-4567` gives `(555) 123-4567`: a leading `+` and digits is a
country code, and goes when the number wouldn't fit with it (up to 3 digits; a pattern with
a `+` of its own keeps it). Text with no `+` fills the slots as it comes.

```tsx
const phone = mask("(999) 999-9999");

<TextInput
  keyboardType="phone-pad"
  onChangeUI={phone}
  onChangeText={(text) => setDigits(phone.unmask(text))} // "5551234567"
/>
```

**4. A search field: the composing word on the JS side.** No control. The query waits for the
keyboard to finish a word, so half-typed pinyin (`zhong`, before it's 中) isn't searched.

```tsx
<TextInput
  placeholder="Search"
  returnKeyType="search"
  onChangeText={(text, { composing }) => {
    if (!composing) setQuery(text); // a debounced resource reads query()
  }}
/>
```

**5. An amount: a custom controller, and state on the UI thread.** Digits fill in from the
right (`$0.05`, `$0.56`, `$5.67`), the cursor stays at the end even when tapped elsewhere, and
the Pay button dims in the same frame when the amount is over the balance, without JS.

```tsx
const balance = createUIValue(0);       // cents; JS sets it when the account loads
const cents = createUIValue(0);
const payable = createUIMemo(() => cents() > 0 && cents() <= balance());

createEffect(() => account()?.balance, (b) => b !== undefined && balance.set(b));

<TextInput
  keyboardType="number-pad"
  defaultValue="$0.00"
  onChangeUI={(next, prev) => {
    "worklet";
    const end = { start: next.text.length };
    if (next.text === prev.text) return { selection: end }; // a tap: back to the end
    const digits = next.text.replace(/\D/g, "").replace(/^0+/, "");
    if (digits.length > 9) return prev;                     // refuse
    const value = Number(digits || "0");
    cents.set(value);
    const text = "$" + (value / 100).toFixed(2);
    return { text, selection: { start: text.length } };
  }}
  onChangeText={(text) => setAmount(parseCents(text))}
/>
<Pressable style={{ opacity: createUIMemo(() => (payable() ? 1 : 0.4)) }} onPress={pay}>
  <Text>Pay</Text>
</Pressable>
```

**6. A chat composer: JS commands.** The draft is saved per channel and restored when the
channel changes, which is state from outside the input, so it's an effect. Picking a mention
rewrites the text around the cursor with `setText`: if the user typed in between, the write is
refused, and the list shows for the new text instead.

```tsx
function Composer(props: { channel: string }) {
  let input!: TextInputHandle;
  const [text, setText] = createSignal("");
  const [mention, setMention] = createSignal<string | null>(null);

  // Outside state → the input: an explicit effect.
  createEffect(
    () => props.channel,
    (channel) => input.setText(drafts.load(channel)),
  );

  const pick = (user: User) => {
    const { text, selection } = input; // as last seen
    const at = text.lastIndexOf("@", selection.start);
    const insert = `@${user.handle} `;
    input.setText(text.slice(0, at) + insert + text.slice(selection.start), {
      start: at + insert.length,
    });
  };

  return (
    <View>
      <Show when={mention()}>{(query) => <MentionList query={query()} onPick={pick} />}</Show>
      <TextInput
        ref={(h) => (input = h)}
        multiline
        onChangeText={(t) => {
          setText(t);
          setMention(mentionBefore(t, input.selection.start)); // "@vic|" → "vic"
          drafts.save(props.channel, t);
        }}
      />
      <Pressable
        onPress={() => {
          send(props.channel, text());
          input.clear();
        }}
      >
        <Text>Send</Text>
      </Pressable>
    </View>
  );
}
```

**7. A notes editor with undo: the text follows JS state.** The history is the source of
truth for undo and redo, and the input follows it through one effect. Typing pushes what the
input already shows, so the effect's `setText` does nothing; Undo changes `present`, so it
writes, and puts the cursor back where it was.

```tsx
const history = createHistory<{ text: string; selection: Selection }>({ text: "", selection: { start: 0, end: 0 } });
let input!: TextInputHandle;

createEffect(
  () => history.present(),
  (s) => input.setText(s.text, s.selection),
);

<TextInput
  ref={(h) => (input = h)}
  multiline
  onChangeText={(text, { composing }) => {
    // One undo step per word, not per letter of the keyboard's draft.
    if (!composing) history.push({ text, selection: input.selection });
  }}
/>
<Pressable onPress={history.undo}><Text>Undo</Text></Pressable>
<Pressable onPress={history.redo}><Text>Redo</Text></Pressable>
```

### Forms backed by a server

The most common form of all: load a record, let the user edit it, save, and see the server's
version again, which may have changed in the meantime (another device, a poll, a push). The
event-count guard can't cover it: it only protects the moment between a keystroke and a JS
write, not "the user edited this field a minute ago and hasn't saved". Each field needs to
remember the last server value it agreed with (its **base**), and compare three values when
the server's changes: the base, the user's text, and the server's new value.

| The server's value | The user's text | Then |
|---|---|---|
| Same as the base | Anything | Nothing to do |
| Changed | Not edited (same as the base) | The input takes the server's value; that's the new base |
| Changed, to the user's text or to what was saved | Edited | The base moves to it; the user's text stays |
| Changed, to something else | Edited | The user's text stays; `conflict()` gives the server's value |

That rule, dirty state, conflicts and validation are a **form library's** job (what
react-hook-form or Formik are on RN), not core's. Core's part is primitives that let a library
do it without racing the keyboard:

| Primitive | What a library needs it for |
|---|---|
| `handle.text`, `handle.selection`, `handle.composing` | The input's state as last seen: the "user's text" in the merge, and whether a word is mid-composition |
| `handle.readText()` | The text now, synchronously (next section), for code no event started: a server response, a timer |
| `handle.focused` (and `onFocus`, `onBlur`) | Touched state, validate on blur, and whether a write must keep the cursor |
| `setText(text, selection?)` → `Promise<{ applied, text }>` | Writes the server's value. Resolves once the UI side has decided: `applied: false` if the user typed first (the guard), and `text` as the controller left it. The library moves its base only on `applied` |
| A focused input's `setText` without a selection keeps the cursor (the controllers' rule), and any `setText` ends the composing word first | A refresh landing in the field being edited doesn't move the cursor or fight the keyboard |
| `setText` of the text already there does nothing, and resolves `applied` | A library can write unconditionally after each merge |
| `onChangeText(text, { composing, source })` | The edits, and whether they're the user's, a JS write's or autofill's |
| `ref` takes several callbacks (`ref={[mine, theirs]}`) | The library's field and the app both hold the handle |
| `onChangeUI` and `chain` | A library adds its own controllers (a schema's `maxLength`, a mask) to the app's, in one chain |
| `defaultValue`, read once, suspends while pending | The input is created with the record's text under `<Loading>`: no empty first frame, no write (to check: a pending read in an untracked `defaultValue` suspends as a JSX read does) |

How a library would build a field on them, in full but for options and errors:

```ts
// In a form library, not in core.
export function createField(source: () => string, options?: { key?: () => unknown }) {
  let input: TextInputHandle | undefined;
  const [text, setText] = createSignal<string>();
  const [base, setBase] = createSignal<string>();
  const [theirs, setTheirs] = createSignal<string>();
  let sent: string | undefined;

  // The one JS → native write: explicit, and only when the user hasn't edited.
  const write = async (value: string) => {
    const result = await input!.setText(value);
    if (result.applied) setBase(result.text), setText(result.text), setTheirs(undefined);
    // Not applied: the user typed first. Their change event makes the field dirty against
    // the old base, and the next refresh is merged again.
  };

  // A new key (a recycled List row showing another item) starts over: no merge.
  createEffect(
    () => options?.key?.(),
    () => {
      sent = undefined;
      setBase(undefined);
    },
  );

  createEffect(source, (remote) => {
    const b = untrack(base), local = untrack(text);
    if (b === undefined || local === b) return void write(remote); // not edited
    if (remote === b) return;                                     // nothing new
    if (local === sent) return void write(remote);                // saved, then normalized
    if (remote === local || remote === sent) return void setBase(remote);
    setTheirs(remote);                                            // a conflict
  });

  return {
    props: {
      ref: (h: TextInputHandle) => (input = h),
      get defaultValue() { return source(); },
      onChangeText: (t: string) => setText(t),
    },
    text: () => text() ?? base(),
    dirty: () => text() !== undefined && text() !== base(),
    conflict: theirs,
    accept: () => theirs() !== undefined && write(theirs()!),
    reset: () => base() !== undefined && write(base()!),
    sent: () => void (sent = text()),
  };
}
```

**8. Edit a profile, save it, refresh it** (with a form library's `createField`, as above).
Solid 2's async does most of the work. The record is
an async memo; `<Loading>` shows the fallback only the first time, so a refresh keeps the
inputs mounted (an input that unmounted would lose its native text). Saving is an `action`:
send, then `refresh` the record. When the server's answer is what was sent, nothing moves; when
the server normalized it (trimmed spaces), the untouched fields take the normalized text; when
someone else changed a field the user is editing, the field shows the conflict.

```tsx
function EditProfile(props: { id: string }) {
  const profile = createMemo(() => api.getProfile(props.id)); // async
  // Changes from elsewhere show up while editing, without losing the edits.
  const poll = setInterval(() => refresh(profile), 30_000);
  onCleanup(() => clearInterval(poll));
  return (
    <Loading fallback={<Spinner />}>
      <ProfileForm id={props.id} profile={profile} />
    </Loading>
  );
}

function ProfileForm(props: { id: string; profile: () => Profile }) {
  const name = createField(() => props.profile().name);
  const bio = createField(() => props.profile().bio);
  const [errors, setErrors] = createSignal<Partial<Record<keyof Profile, string>>>({});
  const [saving, setSaving] = createSignal(false);

  const save = action(async function* () {
    const changes = { name: name.text(), bio: bio.text() };
    name.sent();
    bio.sent();
    await api.updateProfile(props.id, changes); // throws { fields } on a validation error
    yield;
    refresh(props.profile); // the server's version: the fields merge it as above
  });

  const onSave = () => {
    setSaving(true);
    setErrors({});
    save()
      .catch((e) => setErrors(e.fields ?? {}))
      .finally(() => setSaving(false));
  };

  return (
    <View>
      <TextInput {...name.props} placeholder="Name" />
      <Show when={errors().name}>{(e) => <Text style={styles.error}>{e()}</Text>}</Show>
      <Show when={name.conflict()}>
        {(theirs) => (
          <Pressable onPress={name.accept}>
            <Text>Changed elsewhere to "{theirs()}". Use that</Text>
          </Pressable>
        )}
      </Show>

      <TextInput {...bio.props} placeholder="Bio" multiline />

      <Pressable disabled={saving() || !(name.dirty() || bio.dirty())} onPress={onSave}>
        <Text>{saving() ? "Saving…" : "Save"}</Text>
      </Pressable>
      <Pressable onPress={() => (name.reset(), bio.reset())}>
        <Text>Discard</Text>
      </Pressable>
    </View>
  );
}
```

What the primitives cover, in this example:

- **The cursor.** The poll's refresh may land in the field that has focus; its `setText` keeps
  the cursor.
- **The composing word.** A field whose user is mid-word is edited (its `onChangeText` already
  ran), so the library doesn't write. If it did, `setText` would end the word first.
- **A write that loses the race.** The user types between the merge and the write landing:
  `applied: false`, and the base stays, so the next refresh still sees the edit as an edit.
- **Inputs in recycled `List` rows** (an editable list): the slot's item changes as it scrolls,
  and the field starts over for the new item (`key`) instead of merging it as a server change.
  An edit still unsaved when its row scrolls away has to live in the library's state, by key,
  since the native view now shows another item.

### Other common cases

- **A one-time code.** Drawn as six boxes, it's still one input: laid over the boxes,
  invisible (`color: "transparent"`, `caretHidden`, `selectionColor` and
  `underlineColorAndroid` transparent), so a tap on any box focuses it, and the keyboard,
  paste and Android's SMS autofill (`autoComplete="sms-otp"`) work as on any input. Its
  controller keeps digits, 6 at most, and the cursor after the last, so the boxes fill in
  order whatever was tapped. The marker of the next box moves in the keystroke's frame (a UI
  memo off a UI value the controller sets); the digits are `Text`s from JS, a frame later.
  The example's `textinput` screen has it.
- **Show or hide a password.** Changing `secureTextEntry` keeps the text and the cursor
  (checked: `"secret" 6–6` before and after).
- **Autofill and paste.** A password manager's fill or a paste is one change with many
  characters. A controller handles it as text, which is what it needs: a mask given a pasted
  `555.987.6543` formats it, and one given `+1 (555) 123-4567` drops the country code
  (example 3). Telling it apart from typing isn't possible in general (next
  section).
- **Validation.** On blur or on submit, in JS, from `text()`. A check that must hold on every
  keystroke (a length, allowed characters) is a controller; one that only colors something can
  be a UI memo off a UI value the controller sets (example 5).

### RN, mapped

| RN | Solid Native |
|---|---|
| `value={v} onChangeText={setV}` | `onChangeText={setV}`, and an effect if JS changes `v` too |
| `value` that refuses a keystroke (not calling `setV`) | `onChangeUI` returning `prev` |
| Mask in `onChangeText` (flashes the raw text) | `onChangeUI={mask(…)}`, never flashes |
| `maxLength` | Stays a native prop; `maxLength(n)` for a limit that changes (a UI value) |
| `selection` prop | `setSelection` (in an effect, if it follows state) |
| A form from the server (`value={draft.name}`, `useEffect` to reset the draft on refetch) | A form library's field, on core's primitives: a three-way merge that keeps edits and reports conflicts |
| `defaultValue` | Same |

### Synchronous reads and writes

The text has one owner: Android's main thread, where the keyboard edits it. Everything else
either reads a copy or waits its turn there.

```
┌──────────────────────────────── Android main thread ─────────────────────────────────┐
│  Keyboard ──InputConnection──▶ EditText.Editable ──TextWatcher──▶ change event       │
│  (IME process)                 (the text; touched                     │ same task    │
│                                 only from here)                       ▼              │
│                                       ▲                    ┌──────────────────────┐  │
│                                       └── writes ──────────│ UI runtime: control, │  │
│                                                            │ the text's mirror    │  │
│                                                            └──────────▲───────────┘  │
└──────────────────────────────────────────┬────────────────────────────┼──────────────┘
                     event queue (FIFO) ───┤                            │ the UI runtime's lock
                                           ▼                            │ (runOnUISync)
┌──────────────────────────────── JS thread ────────────────────────────┴──────────────┐
│  Solid: onChangeText, handle.text (the last event seen)                              │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Reads can be synchronous.** The mirror on the UI runtime is updated in the task of each
change, so `handle.readText()` (under the UI runtime's lock, as `readOnUI`) gives the text as
of the last finished keystroke, in microseconds. It's fresh, not stable: a keystroke can land
right after. It's seldom needed: events reach JS in one ordered queue, so in any event handler
(a press, a submit), `handle.text` already has every keystroke made before that event.
`readText()` is for code no event started: a server response, a timer, after an `await`.

**Writes can't be, safely.** A write must be decided where keystrokes are ordered, on the main
thread. Deciding it under the UI runtime's lock from JS isn't enough: the keystroke's edit and
the change handler are two steps of one main-thread task, and JS can take the lock between
them, see no new keystroke, and report a write as applied that native then refuses (or that
overwrites the keystroke, RN's lost characters). Blocking JS until the main thread runs the
write is correct, but costs up to a frame, and can deadlock: RN's main thread waits for the JS
runtime in places (`executeSynchronouslyOnSameThread_CAN_DEADLOCK`, the runtime scheduler's
`executeNowOnTheSameThread`). So `setText` returns a promise: the write runs on the main thread
as a task of its own (between keystrokes, never inside one), the guard is checked there
against the real text, and `{ applied, text }` comes back with the next delivery to JS.

Anything that must happen in the keystroke's frame belongs in the controller, which already
runs in the keystroke's own task.

### As built

Where the build differs from the design above, and what the open questions came to:

- **`info.source` is `"keyboard"` or `"js"`; no `"native"`.** A paste or an autofill arrives
  as an ordinary change event; Android doesn't say where it came from. Seldom matters: a
  controller decides on the text, and `next` against `prev` shows a change of many characters
  at once. Where it would (blocking paste into a "confirm password"), it can't be done
  reliably on Android anyway: Gboard's clipboard chip pastes with `commitText`, as typing
  does. The menu's Paste could be caught in an `EditText` subclass (`onTextContextMenuItem`),
  and autofill in its `autofill()`, but RN's `ReactEditText` is RN's; `contextMenuHidden`
  hides the menu.
- **The write guard is the count JS has seen**, not the UI side's latest. A write decided on
  the UI side with the UI side's count could never be refused, and would overwrite typing JS
  hadn't seen. `readText()` counts as seeing it: a write after it is checked against it.
- **Refusing is a correction**, not a veto: native applies the keystroke, and the controller's
  write undoes it before the frame is drawn. It never shows. Gboard took it (a refused
  suggestion, above), checked only with Gboard not composing. `InputFilter`, a real veto,
  wasn't needed so far.
- **The composing range is readable in the change's task** (the spans are already updated
  when RN's `TextWatcher` runs), and `restartInput` after ending a word doesn't make Gboard
  send it again (the `filter` check above).
- **A word the keyboard finishes without changing the text sends no change event.** Core's
  Android library puts a `SpanWatcher` on the input's text (when the UI side first reads the
  composing range), and when the composing span goes without a change, it posts a check and
  dispatches `topComposingEnd` to the input. The UI side's handler runs the controller with
  `composing: null` (`upperCase` gets the finished word); JS's reads the UI side and calls
  `onChangeText`. Not sent for a word our own write ends.
- **Undo.** A correction's text is set inside the change (above), so Android merges it into
  the keystroke: one undo takes both back, to a text the controller had already decided.
- **The name** stayed `onChangeUI`.

### iOS

Not built. `textField:shouldChangeCharactersInRange:replacementString:` is a veto taken before
the edit, on the main thread, where the UI runtime also runs (as Reanimated's does on iOS). So
the controller fits iOS at least as well as Android, maybe with a real veto rather than a
correction. Unchecked: whether the worklet can be called from that delegate synchronously.
The composing word is `markedTextRange` there, and ending it is `unmarkText`.

## Owning the edit (Android)

Status: built (Android); spiked in 69a81e0, made the design after it (below). The API above
stays; `info` gains the edit and a real source.

### Why

Today's controller doesn't take part in an edit: Android applies it, RN's `TextWatcher`
reports it, the controller decides, and a write corrects the text after the fact. Every bug
the device checks found came from that, and every fix was about the timing of callbacks we
don't own (RN's `ReactEditText`, Android's `Editor`, the keyboard's connection):

- a correction set after the change was an undo step of its own, and undo never got past it;
  now its text is set inside `afterTextChanged`, so Android merges it;
- the keyboard sets its cursor after the watchers return, so a correction's cursor is posted
  as a second step;
- a `setText` (autofill, accessibility) makes a new Editable whose cursor is at 0 before the
  change is reported, so the input is marked busy while a change runs;
- the keyboard re-adds its composing span after the watchers too, so a correction that ends
  a word is posted whole, with `restartInput`;
- core's watchers have to be on the text before the first keystroke: attached on focus.

Each fix works and is tested, and each depends on an ordering that a keyboard, an Android
version or an RN upgrade can change. The model has two more limits:

- **The controller sees results, not the edit.** `next` and `prev` don't say what was
  inserted where, so `mask` guesses: one character shorter with a separator at the cursor is
  Backspace; more than the slots hold is a paste; `+` and digits at the start is a country
  code. Domain rules end up inside generic helpers.
- **The source is unknowable.** A paste, an autofill and typing arrive the same way, after
  the fact.

### The idea

Every edit comes in through a method of the text view. In a subclass of `ReactEditText`, each
entry point builds the edit (the range of the current text it replaces, and the text it puts
there), knows where it came from, asks the controller **before** anything is applied, and
applies the decision once: the text, the selection and the composing range, set by us.

```ts
interface Edit {
  start: number; // the range of prev.text replaced…
  end: number;
  text: string;  // …by this
}
type Source = "keyboard" | "paste" | "cut" | "drop" | "autofill" | "accessibility" | "undo" | "redo" | "js" | "native";

onChangeUI(next, prev, { source, edit }) // edit is null for a cursor move
```

`next` is still the text as the edit would leave it, so every controller written so far keeps
working. A paste-only rule becomes the app's line, not a helper's guess:

```ts
const phone = mask("(999) 999-9999");
const pastedPhone: TextControl = (next, prev, { source, edit }) => {
  "worklet";
  if (!edit || (source !== "paste" && source !== "autofill") || !edit.text.startsWith("+1")) return;
  const inserted = edit.text.replace(/^\+1\D*/, "");
  return prev.text.slice(0, edit.start) + inserted + prev.text.slice(edit.end);
};
<TextInput onChangeUI={chain(pastedPhone, phone)} />
```

`mask` reads `edit` too: Backspace over a separator is an edit that deletes one separator,
known, not inferred.

### Where edits come in

| Entry point | Overridden | Source |
| --- | --- | --- |
| The keyboard: `commitText`, `setComposingText`, `setComposingRegion`, `finishComposingText`, `deleteSurroundingText(InCodePoints)`, `replaceText`, batch edits | the `InputConnection` from `onCreateInputConnection`, wrapped (RN's own wrapper, for `onKeyPress`, stays under it) | `keyboard` |
| The menu and shortcuts: paste, paste as plain text, cut, undo, redo | `onTextContextMenuItem` | `paste`, `cut`, `undo`, `redo` |
| Autofill | `autofill(AutofillValue)` | `autofill` |
| An accessibility service's set text | `performAccessibilityAction(ACTION_SET_TEXT)` | `accessibility` |
| Key events (a hardware keyboard, adb) | `onKeyDown` / `onKeyMultiple`, marking the source; the key listener's edit is caught below | `keyboard` |
| Anything else (drag and drop, the spell checker's suggestion popup, "process text", a later Android's path) | an `InputFilter` on the text: it sees every replace before it applies | `drop` if known, else `native` |
| JS (`setText`, `clear`, ...) | core's write, as now | `js` |

The keyboard is most edits, and the one that matters for the cursor and the composing word,
so its connection does the edit itself: it builds the edit as `BaseInputConnection` would,
asks the controller, applies the result with one `replace` over the part that differs
(inside the keyboard's batch edit), then sets the selection and the composing span. The
keyboard's own cursor rule never runs, so nothing has to be corrected after it. Android
reports the final selection to the keyboard at the batch's end, as for any edit.

Undo needs nothing: the applied result is one edit, inside the keyboard's batch, which
Android's undo history records as the user's. An undo goes back to a state the controller
had decided.

The `InputFilter` is the net for the paths that aren't overridden. A decision that only
changes the replaced range (accept, refuse, filter the inserted characters, upper-case them,
cut them to a length) is the filter's return: a real veto, nothing applied twice. A decision
that changes the text outside the range (a mask moving separators) can't be a filter's
return; there the edit goes in and the result follows inside `afterTextChanged` (today's
mechanism, merged into the same undo step), the selection after. These paths are rare.

### Running the controller first

The controller is a worklet on the UI runtime, which runs on the main thread: the thread the
edit is on. Animated's C++ already runs it synchronously from there (the event listener). It
registers a native `decide` on core's `SolidTextInputs`: the view calls it with the input's
tag, the edit, its source, and the state before; it runs the input's controller and returns
the text and selection to apply (or "as is"). Each input's controller is kept by tag on the
UI runtime, registered when the input mounts.

The change event RN sends for the applied edit still reaches the UI side and JS (the UI side
updates its state; JS gets `onChangeText`), but the controller doesn't run again for it.

Without a UI runtime (no animated package), `decide` isn't there: edits apply as they come,
and the controller runs on JS as today, correcting after the fact. (Since docs/ui-layer-plan.md
every app has the UI runtime: core's.)

### Installing it

The subclass needs RN to create it for `<TextInput>`. `ReactTextInputManager` and
`ReactEditText` are `open` (RN 0.88.1): core's `SolidTextInputManager` extends RN's, keeps its
name (`AndroidTextInput`), and creates a `SolidEditText`. RN's C++ component, its measurement
and its state are untouched. RN looks a view manager up in the packages in order, and its
`MainReactPackage` comes before autolinked ones, so core's package goes first in
`MainApplication`:

```kotlin
packageList = SolidCorePackage.first(PackageList(this).packages)
```

The app template has it, and the Expo plugin (`@vipierozan99/solid-native-expo`) adds it.
Without it, inputs are RN's `ReactEditText`: the controller corrects edits after they're
applied (as on iOS), and in dev the input's first change throws with the line above (the UI
side asks native for the view's kind, `inputKind`). Later, a component of core's own (its C++ descriptor, linked
through autolinking's `componentDescriptors`) would need no line in the app.

### What goes, if it holds

The in-watcher corrections for the keyboard, the busy flag during a change, the attach on
focus, the `topComposingEnd` span watcher for the keyboard's own `finishComposingText` (it
comes through our connection), the backspace and overflow guesses in `mask`, and its
country-code rule.

### iOS

`textField(_:shouldChangeCharactersIn:replacementString:)` is this model: the edit before
it's applied, on the main thread, where the UI runtime runs. Returning `false` and setting
the decided text is how iOS formatters work. Paste is `paste(_:)` on a subclass, so `source`
is knowable there too. Owning the edit on Android brings the two platforms to the same model.

### The spike

In order, each with what it must show:

1. **The subclass is what `<TextInput>` makes.** `SolidTextInputManager` registered first; no
   behavior changed yet: every e2e test passes as is.
2. **`decide`, from Kotlin to the controller and back,** synchronously on the main thread.
3. **The keyboard's connection owns its edits:** with `mask`, `upperCase`, `filter`, the
   limit and the one-time code, the e2e tests pass; the cursor is right with no posted step;
   a composing word stays composing under a controller that keeps it, and ends under one
   that rewrites it; undo takes back keystroke and correction in one step; Gboard's real
   keys (autocorrect, a refused suggestion) still behave.
4. **The other entry points** (paste, cut, undo, autofill, accessibility, key events) with
   their `source`, and the `InputFilter` net.
5. **What it cost:** the time per keystroke, against today's.

If a step fails, it says what to keep of today's design.

### What the spike showed (69a81e0)

All five steps hold. Unit tests 450/450, e2e 88/88 (TextInput 18/18), on the emulator, with no
test changed.

1. **The subclass.** `SolidCorePackage` first in `MainApplication`'s package list is enough;
   every `<TextInput>` is a `SolidEditText`.
2. **`decide`.** core's C++ module registers `SolidTextInputs.decideNative` (with the app's
   class loader, from the JS thread). A call puts the request on the newest applier's state and
   runs the graph's dispatcher with `runSyncOnRuntime`, under the UI runtime's lock (so it
   can't race `runOnUISync` from JS). The dispatcher takes it (`takeDecide`), calls core's
   `__solidDecide`, which runs the input's controller, and gives the result back
   (`setDecision`). Until the UI runtime is set up (the native method registered, then
   `decideReady`), `decide` lets the edit go the platform's way.
3. **The keyboard's connection.** The mask types and edits mid-text with the cursor right, and
   no posted step: the decision is one `replace` over the part that differs, then the selection.
   Undo takes back an edit and its correction in one step. With real Gboard, autocorrect under
   `upperCase` is two decided edits (delete `TEH`, commit `the ` → `THE `), and a refused
   suggestion (`hel` → `hello ` refused, `hel` kept, then `help` taken) stays in sync.
4. **The other ways in.** Paste, autofill and accessibility set-text are decided whole, with
   their source. Key events, cut, undo, redo, drag and drop and the spell checker go through an
   `InputFilter` net, set first so RN's `maxLength` filter runs after it. A decision inside the
   edit's range is the filter's return value (a real veto: a hardware key the one-time code
   refuses never lands). A decision that changes text outside the range (a mask moving
   separators) is applied in the change's `afterTextChanged`, so undo still merges it.
5. **Cost.** About 0.15 ms per keystroke (median, 0.2 ms at worst, emulator), counting the trip
   from the main thread to the UI runtime, the controller, and back. Today's path already
   makes the same runtime hop in the change event, so the edit costs about the same.

Found on the way:

- The filter must read `dest`, never the view's `text`. While the view is being built,
  `EditText.getText()` sets the text, which runs the filters again, until the stack overflows.
- A worklet defined after the one that refers to it isn't captured (`decideOnUI` has to come
  before `initOnUI` in the file).
- A decided edit's change event still comes. The UI side remembers the decision, and the event
  that matches it (or matches the edit's own text, when native applies the decision a step
  later) isn't run through the controller again.

Then, made the design (the commit after 6669f5d):

- **Native says when it owns the edit** (`editsOwned`, true once `decideNative` is
  registered). Then the UI side's change and composing-end handlers don't run the controller
  or write: they keep the UI side's state, taking a decided edit's selection. The controller
  runs in one place, before the edit.
- **The in-change corrections are gone** from `SolidTextInputs` (`Correction`, written from
  `afterTextChanged`). `write` stays, for JS writes and a controller's answer to a cursor move.
  `busy` stays too: an edit decided as is may still be a `setText` (autofill, accessibility),
  whose new Editable has its cursor at 0 for a moment.
- **The net's selection is set at the change's end**, no posted step. A refused insert makes
  no change, so its selection is set at once.
- **`info.edit` everywhere**: a JS write, and a change nobody decided (iOS), get the smallest
  edit that explains the change (`diffEdit`).
- **The mask's country-code rule stays.** It's in the helper, which runs on iOS too, where no
  edit is known for a paste. An app that wants its own rule reads `info.source === "paste"`
  and `info.edit` on Android.
- **Left for a phone keyboard that composes** ("Not built yet"): a decision that rewrites a
  composing word ends the word and restarts the keyboard's input, as the old write did. Only
  the `ImeDriver`'s played words cover it.

## Not built yet

- iOS (above): the controller, the writes (`writeText` falls back to RN's command there, and
  `applied` is a guess), the composing word.
- A `"native"` source for paste and autofill (above: not possible in general on Android).
- **To do: suggestions and autocorrect with a keyboard that composes**, on a phone (Gboard,
  Samsung's keyboard, SwiftKey): a controller rewriting or refusing text while a word is
  underlined, a suggestion picked over a rewritten word, autocorrect on space after a
  rewrite. This emulator's Gboard never composes (with or without a hardware keyboard), so
  only the `ImeDriver`'s played composing words cover it so far.
- The first growth of an input whose state doesn't point at the cached spannable yet (only
  the first change, before RN's state update has been applied) is RN's.
- `relayout` adds the input to the backend's registry with no props; like other bound nodes,
  it stays there until the registry is emptied, and the registry's commit hook clones it on
  each JS commit.
- `inputAccessoryView` (iOS only in RN).
