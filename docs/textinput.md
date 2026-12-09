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
  say.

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
go through separators. JS gets the formatted text; the mask gives the digits back.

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

- **A one-time code.** `autoComplete="sms-otp"` (Android's SMS autofill) and `textContentType`
  are native props. A code drawn as six boxes is one input, transparent, over six `Text`s that
  read a UI value set by its controller: the boxes update in the frame of the keystroke.
- **Show or hide a password.** Changing `secureTextEntry` keeps the text and the cursor. RN on
  Android resets the font and moves the cursor to the start; check ours.
- **Autofill and paste.** A password manager's fill or a paste is one change with many
  characters, from neither the keyboard nor JS: `info.source` would be `"native"`. A mask
  given a pasted `+1 (555) 123-4567` keeps the digits that fit.
- **Validation.** On blur or on submit, in JS, from `text()`. A check that must hold on every
  keystroke (a length, allowed characters) is a controller; one that only colors something can
  be a UI memo off a UI value the controller sets (example 5).

### RN, mapped

| RN | Proposed |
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

### Open questions

- **Refusing a change: correct it, or never apply it?** Today `format` corrects: native applies
  the keystroke, and the worklet writes back in the same dispatch, before the draw. A refusal
  done the same way never shows on screen, but the keyboard sees the edit and then its undo:
  check autocorrect and suggestions (outside the composing word; inside it, the input ends the
  composition first). Android's `InputFilter` intercepts the edit before it's applied, which is
  closer to a veto, but it gets a range edit rather than the whole text. Prototype both.
- **Reading the composing range.** RN's change event doesn't carry it. The UI side would read it
  from the `Editable`'s composing spans (`BaseInputConnection.getComposingSpanStart`) in the
  same dispatch. Check that it's already updated when the change listeners run, and that
  `restartInput` after a rewrite doesn't make Gboard or Samsung's keyboard send the word again.
- **The name.** `onChangeUI` fits the other `…UI` names, but it returns the text, which no
  `on…` handler does. `control` is the other candidate.

### iOS

Not built. `textField:shouldChangeCharactersInRange:replacementString:` is a veto taken before
the edit, on the main thread, where the UI runtime also runs (as Reanimated's does on iOS). So
the controller fits iOS at least as well as Android, maybe with a real veto rather than a
correction. Unchecked: whether the worklet can be called from that delegate synchronously.
The composing word is `markedTextRange` there, and ending it is `unmarkText`.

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
