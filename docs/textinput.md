# TextInput: native owns the text, a controller on the UI thread decides it

`TextInput` and its ready-made controllers, in `@vipierozan99/solid-native-core`
(`src/text-input.tsx`, `src/text-control.ts`, and an Android library, `android/`). Native owns
the text; a controller decides each edit on the UI thread before it's applied; JS observes the
text and changes it with commands that can be refused. Android only; iOS isn't built.

## The model

```
 ┌──────────────── in step with the keystroke ────────────────┐       ┌──── a frame or more late ────┐
 │  Android main thread                                       │       │  JS thread                   │
 │  ┌──────────────────┐     the edit    ┌─────────────────┐  │ queue │  ┌────────────────────────┐  │
 │  │ EditText         │ ──────────────▶ │ UI runtime:     │──┼──────▶│  │ Solid: onChangeText,   │  │
 │  │ (owns the text)  │ ◀────────────── │ onChangeUI      │  │       │  │ the handle             │  │
 │  └──────────────────┘   the decision  └─────────────────┘  │ ◀─────┼──│ setText, setSelection  │  │
 └────────────────────────────────────────────────────────────┘ queue │  └────────────────────────┘  │
                                                                      └──────────────────────────────┘
```

- **UI thread: control.** One worklet, `onChangeUI`, sees each edit before it's applied and
  decides the text.
- **JS thread: observe and command.** JS hears what happened and asks for writes, which are
  refused if the user typed since. It never decides the text.

Whatever decides the text has to run in step with the keystroke. From JS it can only be
eventually consistent: that's RN's controlled `value`, and its dropped characters, cursor jumps
and raw text flashing before a mask.

## API

```tsx
import { TextInput, chain, filter, mask, upperCase, type TextInputHandle } from "@vipierozan99/solid-native-core";

let input!: TextInputHandle;
<TextInput
  defaultValue=""
  // Control, on the UI thread, before the edit is applied. A worklet (the Babel plugin adds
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

### The controller

```ts
interface TextState {
  text: string;
  selection: { start: number; end: number };         // start === end: a cursor
  composing: { start: number; end: number } | null;  // the keyboard's word in progress
}
type TextControl = (
  next: TextState,
  prev: TextState,
  info: { source: ChangeSource; edit?: Edit | null },
) => void | string | { text?: string; selection?: { start: number; end?: number } };
```

- **It runs for every change**: a keystroke, a cursor move (`next.text === prev.text`,
  `edit: null`), and writes from JS (`source: "js"`), so what it enforces holds for `setText`
  too. Cursor moves cost nothing on JS, so a controller can keep the cursor out of a fixed
  prefix or at the end of an amount.
- **It returns** nothing (accept), a string (that text, cursor carried over), `{ text?,
  selection? }` (placed exactly; `{ selection }` alone moves the cursor), or `prev` (refuse).
- **It's a worklet, read once** when the input is created. It reads UI values, never JS
  signals, and can set UI values in the same frame. A controller that depends on app state (a
  mask for the picked country) reads a UI value inside.
- **It must be idempotent**: run again on its own output, it gives the same result.
- **`info.edit`** is `{ start, end, text }`: the range of `prev.text` replaced and what replaced
  it. **`info.source`** is `"keyboard"`, `"paste"`, `"cut"`, `"drop"`, `"autofill"`,
  `"accessibility"`, `"undo"`, `"redo"`, `"js"`, or `"native"` (a path not told apart, such as
  the spell checker). Gboard's clipboard chip counts as `"keyboard"`. Where the edit isn't owned
  (iOS, or without core's package, below) the source is only `"keyboard"` or `"js"`, and `edit`
  is the smallest one that explains the change.
- **The cursor, for a string result.** Same length (a case change): it keeps its index.
  Otherwise a cursor in the unchanged start keeps its index, one in the unchanged end keeps its
  distance from the end, and one in the changed middle goes after the replacement. So a filter
  that drops a character typed mid-text leaves the cursor where it would have been.
  `carryCursor` is exported for your own controllers.

**Ready-made controllers**, all worklets; `chain(...)` runs them in order.

- `filter(re)` keeps the characters that match, tested whole (an emoji is one).
- `upperCase` waits for the composing word to finish; pair it with
  `autoCapitalize="characters"` so the keyboard composes in capitals already.
- `maxLength(n | () => n)` drops what goes over, from just before the cursor. `n` may be a UI
  value. Counted in UTF-16 units like RN's `maxLength` prop, without splitting an emoji.
- `mask("(999) 999-9999")` (`9` digit, `a` letter, `*` either) keeps the cursor in place by
  slot when typing or deleting mid-number, keeps selections, lets Backspace over a separator
  delete the character before it, and has `.unmask(text)`. A pasted `+1 (555) 123-4567` gives
  `(555) 123-4567`: a leading country code is dropped when it doesn't fit the slots
  (in a pattern without a `+` of its own).

### The composing word

Android keyboards keep a composing range: the underlined word that suggestions and autocorrect
may still replace, and the Latin letters of a pinyin or kana word before conversion. Inside it
the text is the keyboard's draft. `next.composing` says where it is.

- **Changing the text inside the composing range ends the composition**: the word is committed
  as it stands, the keyboard restarts its input and its suggestions reset. (Not doing so is how
  RN apps get doubled letters when `onChangeText` upper-cases the text.)
- **So a controller that only cares about finished words returns early** while one is composing
  (`if (next.composing) return;`). Anything that may see Chinese or Japanese should: rewriting
  every step breaks pinyin and kana.
- **A controller that must never show some text doesn't wait**: `filter`, `mask` and
  `maxLength` act at once and end the word. With `keyboardType="number-pad"` or
  `autoCorrect={false}` there's usually no composition anyway.
- When the keyboard finishes a word without changing it (a tap elsewhere, the keyboard
  closing), the controller runs again with `composing: null`, and `onChangeText` hears it.
- A write from JS ends the composition first.

### Observing and writing from JS

- **`onChangeText(text, { composing, source })`** gets the text the controller left, once per
  real change (not for a cursor move or a refused keystroke, not for a JS write). `composing`
  lets a search skip half-typed pinyin.
- **The handle's `text`, `selection`, `composing`** are as of the last change JS has seen.
  Events reach JS in one ordered queue, so in any event handler they include every keystroke
  before it. For code no event started (a server response, a timer, after an `await`),
  `readText()` reads the UI side's state synchronously, in microseconds; a keystroke can still
  land right after.
- **Writes**: `setText(text, selection?)`, `setSelection(start, end?)`, `clear()` return a
  promise of `{ applied, text, selection }`. A write goes through the controller, then to
  native between keystrokes. If the user typed something JS hadn't seen, it's refused
  (`applied: false`) and the typing stays. Without a selection, a focused input keeps its
  cursor (at the end if it was there); an unfocused one puts it at the end. Writing what's
  already there does nothing and resolves `applied`.
- **Writes can't be synchronous.** Only the main thread orders writes against keystrokes, and
  blocking JS on it costs up to a frame and can deadlock. Anything that must happen in the
  keystroke's frame belongs in the controller.
- **`ref` takes an array** (`ref={[mine, theirs]}`), so a form library and the app can both
  hold the handle.

### No `value`, and JS writes as an explicit effect

There's no `value` prop: `value={signal()}` would be RN's race. In dev a `value` prop warns
(`SN_TEXT_INPUT_VALUE`) and is ignored. Keeping the text in step with JS state is an effect you
write:

```tsx
const [draft, setDraft] = createSignal("");

<TextInput ref={(h) => (input = h)} onChangeText={setDraft} />;

// JS → native, visibly a command: asynchronous, and refused if the user typed since.
createEffect(
  () => draft(),
  (text) => input.setText(text),
);
```

- `setText` of the current text does nothing, so the loop `onChangeText` → `setDraft` → effect
  → `setText` stops after one turn and doesn't move the cursor.
- A refused write isn't an error: the user's typing wins and the next `onChangeText` brings JS
  up to date.
- `defaultValue` is the text at creation.

Most forms need no effect: `onChangeText` into a signal, and `clear()` or `setText` from the
handlers that reset the form. The effect is for state that changes from outside the input (a
draft loaded from storage, an undo button).

### Other props

The rest are RN's (`placeholder`, `editable`, `multiline`, `secureTextEntry`, `keyboardType`,
`returnKeyType`, `submitBehavior`, `onSubmitEditing`, `onSelectionChange`, `onKeyPress`, …);
the full list is in the API reference. Where they differ from RN:

- **`autoFocus` and `focus()` bring the keyboard up in a Modal too**, where RN leaves it down
  (the dialog gets window focus after the input attaches; core retries for 800 ms).
- **A `multiline` input without a fixed `height` grows with its text** between `minHeight` and
  `maxHeight`, in the keystroke's frame rather than a frame later as in RN.
- **Changing `secureTextEntry`** keeps the text and the cursor.
- `onKeyPress` is soft keyboards only and fires before the text changes, as in RN on Android.

## Examples

**A login form: no control.** Most inputs need none; JS only observes.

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
        submitBehavior="submit" // keeps the keyboard up as focus moves on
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

**Ready-made controllers: a coupon code and a phone number.** Neither ever shows a forbidden
character; JS gets the formatted text and `unmask` gives the digits back.

```tsx
<TextInput
  autoCapitalize="characters"
  autoCorrect={false}
  onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase, maxLength(12))}
  onChangeText={setCode}
/>

const phone = mask("(999) 999-9999");
<TextInput
  keyboardType="phone-pad"
  onChangeUI={phone}
  onChangeText={(text) => setDigits(phone.unmask(text))} // "5551234567"
/>
```

**A search field: skip the composing word on JS.** Half-typed pinyin (`zhong`, before it's 中)
isn't searched.

```tsx
<TextInput
  returnKeyType="search"
  onChangeText={(text, { composing }) => {
    if (!composing) setQuery(text);
  }}
/>
```

**An amount: a custom controller and UI-thread state.** Digits fill in from the right (`$0.05`,
`$0.56`, `$5.67`), the cursor stays at the end even when tapped elsewhere, and the Pay button
dims in the same frame when the amount is over the balance, without JS.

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

**A mention picker: a command that can lose.** Picking a user rewrites the text around the
cursor. If the user typed in between, the write is refused and the list updates from the next
`onChangeText` instead.

```tsx
const pick = (user: User) => {
  const { text, selection } = input; // as last seen
  const at = text.lastIndexOf("@", selection.start);
  const insert = `@${user.handle} `;
  input.setText(text.slice(0, at) + insert + text.slice(selection.start), {
    start: at + insert.length,
  });
};
```

**A one-time code drawn as six boxes** is one invisible input laid over them (`color:
"transparent"`, `caretHidden`, transparent `selectionColor` and `underlineColorAndroid`), so
taps, paste and SMS autofill (`autoComplete="sms-otp"`) work as on any input. Its controller
keeps up to 6 digits with the cursor after the last. The example's `textinput` screen has it.

**Validation** runs in JS on blur or submit. A rule that must hold on every keystroke (length,
allowed characters) is a controller; one that only colors something is a UI memo off a UI value
the controller sets, as in the amount.

### Forms backed by a server

Load a record, let the user edit it, save, and see the server's version again, which may have
changed meanwhile. The event-count guard only covers the moment between a keystroke and a JS
write, not "the user edited this field a minute ago and hasn't saved". Each field has to
remember the last server value it agreed with (its **base**) and merge three ways when the
server's value changes:

| The server's value | The user's text | Then |
|---|---|---|
| Same as the base | Anything | Nothing to do |
| Changed | Not edited (same as the base) | The input takes the server's value; that's the new base |
| Changed, to the user's text or to what was saved | Edited | The base moves to it; the user's text stays |
| Changed, to something else | Edited | The user's text stays; `conflict()` gives the server's value |

That's a form library's job, not core's. Core gives it what it needs: `setText` resolving
`applied` only if the user hadn't typed (and no-op writes resolving `applied`, so it can write
after every merge), `readText()`, `ref` taking several callbacks, and `chain` to join a
library's controllers with the app's. A field built on them (the example's
`src/textinput/field.ts`):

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

In a form, `const name = createField(() => profile().name)`, then `<TextInput {...name.props} />`
and `name.conflict()` to offer the server's value. Call `sent()` on each field before saving,
then `refresh` the record: fields the server normalized take its text, untouched ones follow
it, edited ones keep the edit.

- **Keep the inputs mounted across refreshes.** Put the record under `<Loading>`, which shows
  its fallback only the first time: an input that unmounts loses its native text.
- **Recycled `List` rows**: pass `key` so the field starts over per item. An unsaved edit whose
  row scrolls away has to live in the library's state, by key.

### RN, mapped

| RN | Solid Native |
|---|---|
| `value={v} onChangeText={setV}` | `onChangeText={setV}`, plus an effect if JS changes `v` too |
| A `value` that refuses a keystroke | `onChangeUI` returning `prev` |
| A mask in `onChangeText` (flashes the raw text) | `onChangeUI={mask(…)}`, never flashes |
| `maxLength` | Same; `maxLength(n)` for a limit that changes |
| `selection` prop | `setSelection`, in an effect if it follows state |
| A server-backed form (`value={draft.name}`, reset on refetch) | A form library's field: a three-way merge |

## How it works (Android)

### Installing it

`<TextInput>` is core's `SolidEditText`, a subclass of RN's `ReactEditText`, created by
`SolidTextInputManager`, which extends RN's and keeps its name (`AndroidTextInput`). RN's C++
component, measurement and state are untouched. Android looks view managers up in package order
and RN's `MainReactPackage` comes first, so core's package must go before it in
`MainApplication`:

```kotlin
packageList = SolidCorePackage.first(PackageList(this).packages)
```

The app template has it and the Expo config plugin adds it. **Gotcha:** without it, inputs are
RN's `ReactEditText`, the controller can only correct edits after they're applied, and in dev
the first change throws with the line above.

### Owning the edit

Every way text enters the view builds the edit (range and replacement), tags its source, asks
the controller **before** anything is applied, and applies the decision once.

| Entry point | How | Source |
| --- | --- | --- |
| The keyboard's `commitText`, `setComposingText`, `finishComposingText`, `deleteSurroundingText` | The `InputConnection`, wrapped (RN's wrapper for `onKeyPress` stays under it) | `keyboard` |
| Paste | `onTextContextMenuItem` | `paste` |
| Autofill | `autofill(AutofillValue)` | `autofill` |
| Accessibility set text | `performAccessibilityAction(ACTION_SET_TEXT)` | `accessibility` |
| Everything else: hardware keys, cut, undo, redo, drag and drop, the spell checker | An `InputFilter` (the net), ahead of RN's `maxLength` filter | `keyboard`, `cut`, `undo`, `redo`, `drop`, else `native` |

- **Deciding.** Core's C++ module registers `SolidTextInputs.decideNative`. The view calls it on
  the main thread, where the UI runtime runs, and it runs the controller synchronously under the
  runtime's lock (so it can't race `runOnUISync` from JS). About 0.15 ms a keystroke on the
  emulator. Before the UI runtime is up, edits go the platform's way.
- **Applying.** An accepted edit goes the platform's way, with the keyboard's own cursor and
  composing rules. A changed one is applied as one replace over the part that differs, in a
  batch edit. In the net, a decision inside the edit's range is the filter's return value (a
  real veto); one that changes text outside it (a mask moving separators) is applied in
  `afterTextChanged`. Either way it's one entry in Android's undo history.
- **The change event still comes** for a decided edit, so the UI side updates its state and JS
  gets `onChangeText`; the controller doesn't run again.

### Reads, writes and the composing word

- **State.** RN's change event reaches the UI runtime synchronously, in the edit's main-thread
  task. The UI side keeps each input's text, selection, composing range and event count in
  `globalThis.__solidTextInputs` (by tag); `readText()` reads it with `runOnUISync`.
- **Writes.** `__solidUI.writeText` (`SolidCoreModule.cpp`) calls Kotlin's
  `SolidTextInputs.write` in a main-thread task of its own. It checks
  `canUpdateWithEventCount` against the count **JS** has seen (checking the UI side's latest
  could never refuse, and would overwrite typing JS hadn't seen), ends the composing word if
  asked, and applies the text now, so it knows whether native took it.
- **Selection events** are on natively even without a JS handler and go to the controller on
  the UI thread. A keystroke's own selection event, and those during a write or a text change
  (an autofill briefly puts the cursor at 0), are skipped.
- **Composing** is read from the Editable's composing spans in the edit's task. When the span
  goes without a text change, the input gets a `topComposingEnd` event and JS calls
  `onChangeText`.
- **Growing multiline.** RN relays a multiline input out through a state update that waits for
  the JS thread. A UI-thread change handler instead asks core's applier to lay it out again in
  the next frame callback, which commits before that frame is drawn.

**Tested** by the example's `textinput` screen (`src/TextInputDemo.tsx`) and
`e2e/textinput.e2e.ts` on the emulator (API 36, Gboard), real suggestions and autocorrect
included. The emulator's Gboard doesn't compose, so composing words are played by the app's
`ImeDriver` (debug builds: a broadcast receiver driving the focused input's `InputConnection`).

## iOS

Not built. `textField(_:shouldChangeCharactersIn:replacementString:)` is the same model: the
edit before it's applied, on the main thread where the UI runtime runs. Paste is `paste(_:)` on
a subclass, and the composing word is `markedTextRange` (ended by `unmarkText`). Unchecked:
whether the worklet can be called from that delegate synchronously. Until then `writeText`
falls back to RN's command there, and `applied` is a guess.

## Not built yet

- iOS (above).
- **Composing keyboards on a real phone** (Gboard, Samsung, SwiftKey): rewriting while a word is
  underlined, picking a suggestion over a rewritten word, autocorrect after a rewrite. Only the
  `ImeDriver`'s played words cover it.
- A multiline input's very first growth (before RN's first state update) is RN's.
- `relayout` leaves the input in the animation backend's registry until it's emptied, so the
  registry's commit hook clones it on each JS commit.
- Unchecked: whether a `defaultValue` reading a pending async value suspends under `<Loading>`.
- `inputAccessoryView` (iOS only in RN).
