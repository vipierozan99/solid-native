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

Something that decides the text has to run in step with the keystroke. From JS it can only be
eventually consistent, which is RN's controlled `value`: it re-sends the text after each
keystroke, and native's event counter drops the answers that arrive after the user typed again
(dropped characters, cursor jumps, the raw text flashing before a mask).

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

- **`onChangeUI(next, prev, info)`** runs on the UI thread for every change: a keystroke, a
  cursor move (`next.text === prev.text`, `edit: null`), a write from JS. It returns nothing
  (accept), a string (that text, the cursor carried over), `{ text?, selection? }` (placed
  exactly; `{ selection }` alone moves the cursor), or `prev` (refuse).
- It's a worklet: it reads UI values, never JS signals, and can set UI values (a counter, a
  "valid" flag) in the same frame. It must give the same result when run again on its own
  output. It's read once, when the input is created: one that changes with the app (a mask for
  the country picked) reads a UI value inside.
- **`info.edit`** is `{ start, end, text }`: the range of `prev.text` replaced, and what
  replaced it. **`info.source`** is where it came from: `"keyboard"`, `"paste"`, `"cut"`,
  `"drop"`, `"autofill"`, `"accessibility"`, `"undo"`, `"redo"`, `"js"`, or `"native"` (a path
  not told apart, such as the spell checker's popup). Gboard's clipboard chip pastes as typing
  does, so it's `"keyboard"`. Where the edit isn't owned (iOS, or RN's own input when core's
  package isn't installed, below), the source is `"keyboard"` or `"js"` and `edit` is the
  smallest one that explains the change (`diffEdit`).
- **The cursor, for a string result.** The same length as `next.text` (a case change): the
  cursor keeps its index. Otherwise the unchanged start and end are found: a cursor in the
  unchanged start keeps its index, one in the unchanged end keeps its distance from the end,
  one in the changed middle goes to the end of what replaced it. So a filter that drops a
  character typed mid-text leaves the cursor where it would have been. `carryCursor` is
  exported for controllers of one's own.
- **Cursor moves** (a tap, a drag, arrow keys) reach the controller at no cost on JS, so it can
  keep the cursor out of a fixed prefix (`+1 `) or at the end of an amount. JS gets them only
  with `onSelectionChange`.
- **JS writes go through it too** (`source: "js"`), so whatever it enforces holds for
  `setText`. Before an input's first commit, a write is its starting text, run through the
  controller on JS.

**Ready-made controllers**, all worklets; `chain(...)` runs them in order, each on what the one
before left.

- `filter(re)` keeps the characters that match, tested whole (an emoji is one), at once.
- `upperCase` waits for the keyboard's composing word; pair it with
  `autoCapitalize="characters"` so the keyboard composes in capitals already.
- `maxLength(n | () => n)` drops what goes over, from just before the cursor (what was typed or
  pasted). `n` may change (`() => limit()`, a UI value). Counted in UTF-16 units as RN's
  `maxLength` prop does, never cutting an emoji in half. RN's prop stays too, for a fixed limit.
- `mask("(999) 999-9999")` (`9` a digit, `a` a letter, `*` either) places the cursor by slots:
  after as many typed characters as were before it, so typing or deleting mid-number keeps it
  in place. It keeps a selection (select all, a drag of its handles), lets Backspace over a
  separator delete the character before it, and has `.unmask(text)`. A leading `+` and digits
  is a country code (in a pattern without a `+` of its own): when the text doesn't fit the
  slots with it, its digits (up to 3) go, so a pasted `+1 (555) 123-4567` gives
  `(555) 123-4567`. That rule is in the helper because iOS doesn't know a paste from typing; on
  Android an app can write its own from `info.source === "paste"` and `info.edit`.

### The composing word

Android keyboards keep a composing range: the underlined word that suggestions and autocorrect
may still replace, and the Latin letters of a pinyin or kana word before they're converted.
Inside it the text is the keyboard's draft.

- The controller sees every composing step, and `next.composing` says where the word is.
- A result that changes the text inside the composing range (or refuses a change to it) ends
  the composition: the word is committed as it stands and the keyboard restarts its input.
  Otherwise the keyboard writes its word back over the result: the doubled letters RN apps get
  on some keyboards when `onChangeText` upper-cases the text. Its suggestions for that word
  reset.
- So a controller that only cares about finished words returns early while one is composing
  (`if (next.composing) return;`): the raw word shows underlined until it's done. Anything
  written for text that may be Chinese or Japanese should, since a controller that rewrites
  every step breaks pinyin and kana.
- One that must never show some text doesn't wait: `filter`, `mask` and `maxLength` act at
  once, which ends the word. With `keyboardType="number-pad"` or `autoCorrect={false}` there's
  usually no composition to end.
- When the keyboard ends a word without changing it (`finishComposingText`: a tap elsewhere,
  the keyboard closing), the controller runs with `composing: null`, so `upperCase` gets the
  finished word, and `onChangeText` hears the word is done.
- A write from JS ends the composition first: JS doesn't know the keyboard's state.

### Observing and writing from JS

- **`onChangeText(text, { composing, source })`** gets the text the controller left, once per
  real change (a cursor move or a refused keystroke isn't one). `source` is `"keyboard"`; a JS
  write doesn't call it, as in RN. `composing` lets a search skip half-typed pinyin.
- **The handle.** `text`, `selection`, `composing`: as of the last change JS has seen. Events
  reach JS in one ordered queue, so in any event handler (a press, a submit) they have every
  keystroke made before it. `readText()` gives the UI side's state now, synchronously (under
  the UI runtime's lock, in microseconds), for code no event started: a server response, a
  timer, after an `await`. It's fresh, not stable: a keystroke can land right after.
  `focused` (and `isFocused()`, as RN's ref).
- **Writes: `setText(text, selection?)`, `setSelection(start, end?)`, `clear()`** return a
  promise of `{ applied, text, selection }`. A write goes through the controller, then to
  native as a main-thread task of its own, between keystrokes. It carries the event count JS
  had last seen (RN's rule; `readText()` counts as seeing): if the user typed something JS
  hadn't seen, it's refused (`applied: false`) and the typing stays. Without a selection: with
  focus, the cursor is carried over (kept at the end if it was there); without focus, the end.
  The text and selection the input already has does nothing and resolves `applied`.
- **Writes can't be synchronous.** A write must be decided on the main thread, where keystrokes
  are ordered. Deciding it under the UI runtime's lock from JS isn't enough: a keystroke's edit
  and its change handler are two steps of one main-thread task, and JS could take the lock
  between them and report as applied a write that native then refuses. Blocking JS until the
  main thread runs the write costs up to a frame and can deadlock (RN's main thread waits for
  the JS runtime in places). Anything that must happen in the keystroke's frame belongs in the
  controller.
- **`ref` takes an array** (`ref={[mine, theirs]}`): a form library's field and the app can
  both hold the handle.

### No `value`, and JS writes as an explicit effect

There's no `value` prop: not `value={signal()}`, which would be RN's race, and not a UI value
either, whose `set` from JS would bypass the event-count guard. In dev, a `value` prop warns
(`SN_TEXT_INPUT_VALUE`) and is ignored. Keeping the text in step with JS state is an effect the
app writes:

```tsx
const [draft, setDraft] = createSignal("");

<TextInput ref={(h) => (input = h)} onChangeText={setDraft} />;

// JS → native, visibly a command: asynchronous, and refused if the user typed since.
createEffect(
  () => draft(),
  (text) => input.setText(text),
);
```

- `setText` of what the input already has does nothing, so the loop `onChangeText` →
  `setDraft` → effect → `setText` stops after one turn and doesn't move the cursor.
- A refused write isn't an error: the user's typing wins, and the next `onChangeText` brings JS
  up to date.
- A selection that follows state is the same: `createEffect(() => sel(), (s) => input.setSelection(s.start, s.end))`.
- `defaultValue` is the text at creation.

Most forms need neither: `onChangeText` into a signal, and `clear()` or `setText` from the
handlers that reset the form. The effect is for state that changes from outside the input (a
draft loaded from storage, an undo button).

### Other props

- As RN's: `placeholder`, `placeholderTextColor`, `editable`, `multiline`, `maxLength`,
  `secureTextEntry`, `autoCapitalize`, `autoCorrect`, `autoComplete`, `autoFocus`,
  `keyboardType`, `returnKeyType`, `submitBehavior`, `caretHidden`, `selectionColor`,
  `contextMenuHidden`, `underlineColorAndroid`, `onChange`, `onFocus`, `onBlur`,
  `onSubmitEditing`, `onEndEditing`, `onSelectionChange`, `onKeyPress`,
  `onContentSizeChange`, `style`.
- **`autoFocus` and `focus()` bring the keyboard up, in a Modal too.** Android shows the
  keyboard for a focused input only once its window has focus, and a Modal's dialog gets it a
  moment after the input is attached (and after `onShow`); RN leaves the keyboard down there. A
  focus that asked for the keyboard asks again over the next 800 ms (`FOCUS_RETRIES`), until
  the keyboard is up or the input loses focus.
- **`onKeyPress`** gets `nativeEvent.key` (the character, `Backspace` or `Enter`) before the
  text changes, from soft keyboards only, as RN on Android.
- **A `multiline` input without a fixed `height` grows with its text**, between `minHeight` and
  `maxHeight`, then scrolls; `onContentSizeChange` follows it from JS. It grows in the frame of
  the keystroke (RN's own relayout waits for the JS thread, so the new line is first drawn at
  the old height): how is under "How it works".
- **Changing `secureTextEntry`** (show or hide a password) keeps the text and the cursor.

## Examples

**A login form: no control.** Most inputs need none; JS only observes, as with RN's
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

**A coupon code: ready-made controllers.** Never shows a lowercase or forbidden character; with
autocorrect off there's no composing word to end.

```tsx
<TextInput
  autoCapitalize="characters"
  autoCorrect={false}
  onChangeUI={chain(filter(/[A-Za-z0-9]/), upperCase, maxLength(12))}
  onChangeText={setCode}
/>
```

**A phone number: a mask.** JS gets the formatted text; the mask gives the digits back.

```tsx
const phone = mask("(999) 999-9999");

<TextInput
  keyboardType="phone-pad"
  onChangeUI={phone}
  onChangeText={(text) => setDigits(phone.unmask(text))} // "5551234567"
/>
```

**A search field: the composing word on the JS side.** The query waits for the keyboard to
finish a word, so half-typed pinyin (`zhong`, before it's 中) isn't searched.

```tsx
<TextInput
  placeholder="Search"
  returnKeyType="search"
  onChangeText={(text, { composing }) => {
    if (!composing) setQuery(text); // a debounced resource reads query()
  }}
/>
```

**An amount: a custom controller, and state on the UI thread.** Digits fill in from the right
(`$0.05`, `$0.56`, `$5.67`), the cursor stays at the end even when tapped elsewhere, and the Pay
button dims in the same frame when the amount is over the balance, without JS.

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

**A chat composer: JS commands.** The draft is saved per channel and restored when the channel
changes: state from outside the input, so an effect. Picking a mention rewrites the text around
the cursor with `setText`; if the user typed in between, the write is refused and the list
shows for the new text instead.

```tsx
function Composer(props: { channel: string }) {
  let input!: TextInputHandle;
  const [text, setText] = createSignal("");
  const [mention, setMention] = createSignal<string | null>(null);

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

**A one-time code.** Drawn as six boxes, it's one input laid over them, invisible
(`color: "transparent"`, `caretHidden`, `selectionColor` and `underlineColorAndroid`
transparent), so a tap on any box focuses it, and the keyboard, paste and SMS autofill
(`autoComplete="sms-otp"`) work as on any input. Its controller keeps digits, 6 at most, and the
cursor after the last, so the boxes fill in order whatever was tapped. The marker of the next
box moves in the keystroke's frame (a UI memo off a UI value the controller sets); the digits
are `Text`s from JS, a frame later. The example's `textinput` screen has it.

**Validation.** On blur or on submit, in JS, from `text()`. A check that must hold on every
keystroke (a length, allowed characters) is a controller; one that only colors something can be
a UI memo off a UI value the controller sets (the amount above).

### Forms backed by a server

Load a record, let the user edit it, save, and see the server's version again, which may have
changed meanwhile (another device, a poll, a push). The event-count guard only protects the
moment between a keystroke and a JS write, not "the user edited this field a minute ago and
hasn't saved". Each field has to remember the last server value it agreed with (its **base**),
and compare three values when the server's changes:

| The server's value | The user's text | Then |
|---|---|---|
| Same as the base | Anything | Nothing to do |
| Changed | Not edited (same as the base) | The input takes the server's value; that's the new base |
| Changed, to the user's text or to what was saved | Edited | The base moves to it; the user's text stays |
| Changed, to something else | Edited | The user's text stays; `conflict()` gives the server's value |

That rule, dirty state, conflicts and validation are a form library's job, not core's. Core
gives it what it needs to do that without racing the keyboard: the handle's state as last seen
and `readText()`; `focused`; `setText` resolving `applied` only if the user hadn't typed, with
the text as the controller left it, keeping a focused input's cursor and ending a composing
word first; `setText` of the text already there resolving `applied`, so a library can write
after every merge; `ref` taking several callbacks; and `chain`, so a library's controllers (a
schema's `maxLength`, a mask) join the app's.

A field on them, in full but for options and errors (the example app's
`src/textinput/field.ts` is this):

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

Used in a profile form: the record is an async memo under `<Loading>`, which shows the fallback
only the first time, so a refresh keeps the inputs mounted (an input that unmounted would lose
its native text). Saving is an `action`: send, then `refresh` the record. When the server's
answer is what was sent, nothing moves; when the server normalized it (trimmed spaces), the
untouched fields take the normalized text; when someone else changed a field the user is
editing, the field shows the conflict.

```tsx
function EditProfile(props: { id: string }) {
  const profile = createMemo(() => api.getProfile(props.id)); // async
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
  const [saving, setSaving] = createSignal(false);

  const save = action(async function* () {
    const changes = { name: name.text(), bio: bio.text() };
    name.sent();
    bio.sent();
    await api.updateProfile(props.id, changes);
    yield;
    refresh(props.profile); // the server's version: the fields merge it as above
  });

  return (
    <View>
      <TextInput {...name.props} placeholder="Name" />
      <Show when={name.conflict()}>
        {(theirs) => (
          <Pressable onPress={name.accept}>
            <Text>Changed elsewhere to "{theirs()}". Use that</Text>
          </Pressable>
        )}
      </Show>
      <TextInput {...bio.props} placeholder="Bio" multiline />
      <Pressable
        disabled={saving() || !(name.dirty() || bio.dirty())}
        onPress={() => (setSaving(true), save().finally(() => setSaving(false)))}
      >
        <Text>{saving() ? "Saving…" : "Save"}</Text>
      </Pressable>
      <Pressable onPress={() => (name.reset(), bio.reset())}>
        <Text>Discard</Text>
      </Pressable>
    </View>
  );
}
```

- A refresh landing in the focused field keeps the cursor; a field whose user is mid-word is
  already edited, so the library doesn't write to it.
- A write that loses the race (the user typed between the merge and the write) comes back
  `applied: false`; the base stays, so the next refresh still sees the edit as an edit.
- In recycled `List` rows the field starts over for each new item (`key`). An edit still
  unsaved when its row scrolls away has to live in the library's state, by key, since the
  native view now shows another item.

### RN, mapped

| RN | Solid Native |
|---|---|
| `value={v} onChangeText={setV}` | `onChangeText={setV}`, and an effect if JS changes `v` too |
| `value` that refuses a keystroke (not calling `setV`) | `onChangeUI` returning `prev` |
| Mask in `onChangeText` (flashes the raw text) | `onChangeUI={mask(…)}`, never flashes |
| `maxLength` | Same; `maxLength(n)` for a limit that changes |
| `selection` prop | `setSelection` (in an effect, if it follows state) |
| A form from the server (`value={draft.name}`, `useEffect` to reset the draft on refetch) | A form library's field on the handle: a three-way merge that keeps edits and reports conflicts |
| `defaultValue` | Same |

## How it works (Android)

### Installing it

`<TextInput>` is core's `SolidEditText`, a subclass of RN's `ReactEditText`, created by
`SolidTextInputManager`, which extends RN's and keeps its name (`AndroidTextInput`). RN's C++
component, its measurement and its state are untouched. Android looks view managers up in
package order and RN's `MainReactPackage` comes before autolinked ones, so core's package goes
first in `MainApplication`:

```kotlin
packageList = SolidCorePackage.first(PackageList(this).packages)
```

The app template has it, and the Expo config plugin (`@vipierozan99/solid-native-expo`) adds
it. Without it, inputs are RN's `ReactEditText`: the controller corrects each edit after it's
applied, through a write, and in dev the input's first change throws with the line above.

### Owning the edit

Each way text comes into the view builds the edit (the range it replaces and the text it puts
there), knows where it came from, asks the controller **before** anything is applied, and
applies the decision once.

| Entry point | How | Source |
| --- | --- | --- |
| The keyboard's `commitText`, `setComposingText`, `finishComposingText`, `deleteSurroundingText` (outside a composing word) | The `InputConnection` from `onCreateInputConnection`, wrapped (RN's wrapper, for `onKeyPress`, stays under it) | `keyboard` |
| Paste, paste as plain text | `onTextContextMenuItem`: decided whole | `paste` |
| Autofill | `autofill(AutofillValue)`: decided whole | `autofill` |
| An accessibility service's set text | `performAccessibilityAction(ACTION_SET_TEXT)`: decided whole | `accessibility` |
| Everything else: key events (a hardware keyboard), cut, undo, redo, drag and drop, the spell checker, the keyboard's other calls | An `InputFilter` (the net), first, before RN's `maxLength` filter: it sees every replace before it applies | `keyboard`, `cut`, `undo`, `redo`, `drop`, else `native` |

- **Applying.** An edit the controller takes as it is goes the platform's way, with the
  keyboard's own cursor and composing rules. One it changes is applied as one replace over the
  part that differs, inside a batch edit, then the selection, and the composing span if the
  text is what the keyboard composed. If a composing word is gone, the keyboard's input is
  restarted.
- **The net.** A decision within the edit's range is the filter's return value: a real veto (a
  hardware key the one-time code refuses never lands). A decision that changes text outside it
  (a mask moving separators) is applied in the change's `afterTextChanged`. Its selection is
  set at the change's end. The filter reads `dest`, never the view's `text`: while the view is
  built, `getText()` sets the text, which runs the filters again.
- **Undo.** A decided edit is one edit in Android's undo history, and a correction applied in
  `afterTextChanged` is merged into the edit (as for a formatter), so one undo takes back a
  keystroke and the controller's rewrite, to a text the controller had decided.
- **Deciding.** Core's C++ module registers `SolidTextInputs.decideNative`. The view calls it
  on the main thread, which is where the UI runtime runs; it runs the input's controller
  synchronously under the UI runtime's lock (`runSyncOnRuntime`, so it can't race
  `runOnUISync` from JS) through core's `__solidDecide`, and returns the text and selection to
  apply, or "as is". Until the UI runtime is set up, edits go the platform's way. About 0.15 ms
  a keystroke on the emulator (median), the same runtime hop the change event already makes.
- **The change event still comes** for a decided edit: the UI side updates its state from it
  (taking the decided selection) and JS gets `onChangeText`, but the controller doesn't run
  again. The UI side knows the edit is owned from `editsOwned` (set once `decideNative` is
  registered) and the view's kind (`inputKind`).

### Reads, writes and the composing word

- **Reads.** RN's change event reaches the UI runtime synchronously, in the main-thread task
  of the edit (the event listener of core's UI-thread layer). The UI side keeps each input's
  state there (`globalThis.__solidTextInputs`, by tag): text, selection, composing range, the
  last event count. `readText()` reads it with `runOnUISync`.
- **Writes.** `__solidUI.writeText` (C++, `SolidCoreModule.cpp`) calls Kotlin's
  `SolidTextInputs.write` through JNI, in a main-thread task of its own (`runOnUIAsync`). It
  resolves the view, checks `canUpdateWithEventCount`, ends the composing word if asked
  (removing its spans, then `restartInput`), and runs RN's `setTextAndSelection` on the view
  now rather than at the next mount, so it knows whether native took it. A JS write and a
  controller's answer to a cursor move go this way. The guard is the count JS has seen, not
  the UI side's latest: a write checked against the UI side's count could never be refused,
  and would overwrite typing JS hadn't seen.
- **Busy.** While a text change runs, and while a write is posted or running, the input is
  busy and its selection events are skipped: they aren't the user's. An autofill's or an
  accessibility service's `setText` makes a new Editable whose cursor is at 0 before the
  change event comes, which would otherwise read as a cursor move.
- **Selection events** are turned on natively even without a JS handler, and reach the
  controller on the UI thread (no JS event per move). A keystroke's own selection event is
  skipped: the change handler accounts for it.
- **Composing.** `next.composing` is read from the Editable's composing spans in the edit's own
  task. Core watches the spans from when the UI side first reads them, on focus (an
  `onFocusUI` handler), so the watchers are there before the first keystroke. When the
  composing span goes without a text change, the input gets a `topComposingEnd` event, and JS
  reads the UI side and calls `onChangeText`. Not sent for a word our own write ends.
- **Growing multiline.** Fabric measures a multiline input from Android's cached spannable of
  its text, but RN relays it out through a state update that waits for the JS thread's event
  beat. So a multiline `TextInput` has a UI-thread change handler that asks core's applier to
  lay it out again (`relayout`): an empty layout update returned from the next frame callback,
  which commits before that frame is drawn. Cloning a measured node dirties its measurement, so
  the input measures its text again. It can't be done in the change event itself: the cached
  spannable is updated after the change listeners run.

### Checked on the emulator

The example's `textinput` screen (`src/TextInputDemo.tsx`) has a section per behavior above,
and `e2e/textinput.e2e.ts` checks each on the emulator (API 36, Gboard), including real
Gboard suggestions and autocorrect. The emulator's Gboard doesn't compose (it commits each
letter, with or without a hardware keyboard), so composing words are played by the app's
`ImeDriver` (debug builds: a broadcast receiver that calls `setComposingText` / `commitText` on
the focused input's `InputConnection`), one sequence per broadcast, since a real keyboard ends a
composing word it didn't start.

## iOS

Not built. `textField(_:shouldChangeCharactersIn:replacementString:)` is the same model: the
edit before it's applied, on the main thread, where the UI runtime runs; returning `false` and
setting the decided text is how iOS formatters work. Paste is `paste(_:)` on a subclass, so
the source is knowable there too. The composing word is `markedTextRange`, and ending it is
`unmarkText`. Unchecked: whether the worklet can be called from that delegate synchronously.
Until it's built, `writeText` falls back to RN's command there, and `applied` is a guess.

## Not built yet

- iOS (above): the controller before the edit, the writes, the composing word.
- **Suggestions and autocorrect with a keyboard that composes**, on a phone (Gboard, Samsung's
  keyboard, SwiftKey): a controller rewriting or refusing text while a word is underlined, a
  suggestion picked over a rewritten word, autocorrect on space after a rewrite. Only the
  `ImeDriver`'s played words cover it so far.
- The first growth of a multiline input whose state doesn't point at the cached spannable yet
  (the first change, before RN's state update is applied) is RN's.
- `relayout` adds the input to the backend's registry with no props; like other bound nodes,
  it stays there until the registry is emptied, and the registry's commit hook clones it on
  each JS commit.
- A `defaultValue` that reads a pending async value: unchecked whether it suspends under
  `<Loading>` as a JSX read does.
- `inputAccessoryView` (iOS only in RN).
