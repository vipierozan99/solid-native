import { onCleanup, untrack } from "solid-js";
import type { TextInputBlurEvent, TextInputChangeEvent, TextInputContentSizeChangeEvent, TextInputEndEditingEvent, TextInputFocusEvent, TextInputKeyPressEvent, TextInputSelectionChangeEvent, TextInputSubmitEditingEvent } from "./events";
import Platform from "react-native/Libraries/Utilities/Platform";
import {
  afterCommit,
  createElement,
  devWarn,
  enableNativeEvent,
  type HostNode,
  type JSX,
  type NativeSyntheticEvent,
} from "@vipierozan99/solid-native-renderer";
import { applyProps, type Style, type ViewProps } from "./index";
import { forward } from "./forward";
import { getUILayerBridge } from "./ui/layer";
import { Keyboard } from "./keyboard";
import type { StyleProp, TextStyle } from "./style";
import {
  carryCursor,
  clampSelection,
  diffEdit,
  resolveControl,
  type ChangeInfo,
  type ChangeSource,
  type ControlResult,
  type Edit,
  type Selection,
  type TextControl,
  type TextState,
} from "./text-control";


/** What a `TextInput`'s `ref` receives: its state as last seen, and commands, since native owns the text. */
export interface TextInputHandle {
  /** The text as of the last change JS has seen (as the controller left it), or the last write. */
  readonly text: string;
  /** The selection as of the last change, cursor move or write JS has seen. */
  readonly selection: Selection;
  /** The keyboard's word in progress as of the last change JS has seen, or null. */
  readonly composing: Selection | null;
  /** Whether the input has focus. */
  readonly focused: boolean;
  /** `focused`, as RN's TextInput ref has it. */
  isFocused(): boolean;
  /**
   * The state now, synchronously: read on the UI runtime, under its lock (as `readOnUI`), so
   * it has every keystroke that has finished. For code no event started (a server response,
   * a timer); in an event handler `text` is already current. Without a UI runtime, `text`'s.
   */
  readText(): TextState;
  /**
   * Replaces the text, through the controller. The selection defaults to the cursor carried
   * over when the input has focus, the end when it doesn't. Asynchronous: decided on the main
   * thread, refused (`applied: false`) if the user typed first. The same text and selection as
   * now does nothing. Ends the keyboard's word in progress.
   */
  setText(text: string, selection?: { start: number; end?: number }): Promise<WriteResult>;
  /** Moves the selection, through the controller; as `setText`. */
  setSelection(start: number, end?: number): Promise<WriteResult>;
  /** `setText("")`. */
  clear(): Promise<WriteResult>;
  focus(): void;
  blur(): void;
}

/** What a write did: whether native took it, and the text and selection it left. */
export interface WriteResult {
  applied: boolean;
  text: string;
  selection: Selection;
}

/** `onChangeText`'s second argument. */
export interface TextChangeInfo {
  /** Whether the keyboard has a word in progress (a pinyin draft, an underlined word). */
  composing: boolean;
  source: "keyboard";
}

export type { ChangeInfo, ChangeSource, ControlResult, Edit, Selection, TextControl, TextState };

/** A change event's `nativeEvent` (RN's name). */
export interface TextInputChangeEventData {
  text: string;
  eventCount: number;
  selection?: { start: number; end: number };
}

/** A TextInput's `ref`: called with its handle. */
export type TextInputRef = (handle: TextInputHandle) => void;

export interface TextInputProps extends Omit<ViewProps, "ref"> {
  /** The initial text, read once. There's no `value`: native owns the text (see `setText`). */
  defaultValue?: string;
  placeholder?: string;
  placeholderTextColor?: string;
  editable?: boolean;
  multiline?: boolean;
  maxLength?: number;
  secureTextEntry?: boolean;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  autoCorrect?: boolean;
  autoFocus?: boolean;
  keyboardType?: "default" | "number-pad" | "decimal-pad" | "numeric" | "email-address" | "phone-pad" | "url";
  returnKeyType?: "done" | "go" | "next" | "search" | "send";
  /**
   * What the return key does. `"blurAndSubmit"` (single-line's default): `onSubmitEditing`, then
   * the input loses focus and the keyboard goes down. `"submit"`: `onSubmitEditing` and it
   * keeps focus (a form that moves to the next field: `returnKeyType="next"`). `"newline"`
   * (multiline's default): a new line, no submit.
   */
  submitBehavior?: "submit" | "blurAndSubmit" | "newline";
  /** Android's autofill hint (`"sms-otp"`, `"email"`, `"password"`...). */
  autoComplete?: string;
  /** Hides the cursor (an input drawn by the app, such as a one-time code's boxes). */
  caretHidden?: boolean;
  /** The selection's highlight (and handles') color. */
  selectionColor?: string;
  /** Hides the long-press menu (copy, paste). */
  contextMenuHidden?: boolean;
  /** Android's underline under the text; `"transparent"` hides it. */
  underlineColorAndroid?: string;
  style?: StyleProp<TextStyle>;
  /**
   * The controller: a worklet run on the UI thread for every change before it's drawn (a
   * keystroke, a cursor move, a JS write), which decides the text (see {@link TextControl}).
   * Read once, when the input is created. Needs @vipierozan99/solid-native-animated in the app;
   * without it, it runs on JS and corrects the text after the raw keystroke is drawn.
   */
  onChangeUI?: TextControl;
  /** The text after each change, as the controller left it. */
  onChangeText?: (text: string, info: TextChangeInfo) => void;
  onChange?: (event: TextInputChangeEvent) => void;
  onFocus?: (event: TextInputFocusEvent) => void;
  onBlur?: (event: TextInputBlurEvent) => void;
  onSubmitEditing?: (event: TextInputSubmitEditingEvent) => void;
  onEndEditing?: (event: TextInputEndEditingEvent) => void;
  /** `nativeEvent.selection` is `{ start, end }`. A JS event per cursor move. */
  onSelectionChange?: (event: TextInputSelectionChangeEvent) => void;
  /**
   * A key typed on the soft keyboard (`nativeEvent.key`: the character, `Backspace` or
   * `Enter`), before the text changes. Android sends it only for soft keyboards.
   */
  onKeyPress?: (event: TextInputKeyPressEvent) => void;
  /**
   * The content's size (`nativeEvent.contentSize`: `{ width, height }`, dp), when it changes.
   * A `multiline` input without a fixed `height` grows with its text by itself (natively,
   * between `minHeight` and `maxHeight`); this is for following it from JS.
   */
  onContentSizeChange?: (event: TextInputContentSizeChangeEvent) => void;
  /**
   * Gets the handle: a callback, or (`ref={input}`) a variable, which Solid's compiler assigns.
   * Several can (a form library's and the app's).
   */
  ref?: TextInputHandle | TextInputRef | TextInputRef[];
}

const OWN = new Set(["children", "ref", "value", "defaultValue", "onChangeText", "onChange", "onChangeUI", "onSelectionChange", "onFocus", "onBlur"]);

// The focused input, for `Keyboard.dismiss` (RN's TextInputState).
let focused: HostNode | null = null;

/**
 * When a focus asked for the keyboard and it didn't come up, asks again: ms after the request.
 * Android's focus shows the keyboard only once the input's window has focus, and a Modal's
 * dialog gets it a moment after the input is attached (or after `onShow`): the first try finds
 * no focused window and the keyboard stays down (`mInputShown=false`), though the input has the
 * cursor. Each retry stops once the keyboard is up or the input lost focus.
 */
const FOCUS_RETRIES = [50, 150, 300, 500, 800];

/** The app's setup error a TextInput reports in dev, once: React Native's own input where core's should be. */
const NOT_SOLID_INPUT =
  "TextInput: this input is React Native's own, so its controller corrects edits after they're applied. " +
  "Solid Native's comes from SolidCorePackage, which must be first in the app's packages (Android looks " +
  "view managers up in package order). In MainApplication.kt: " +
  "packageList = SolidCorePackage.first(PackageList(this).packages) (import dev.solidnative.core.SolidCorePackage). " +
  "Expo apps get it from @vipierozan99/solid-native-expo's config plugin.";
let setupReported = false;
declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

/** The focused text input's node, or null. */
export function focusedInput(): HostNode | null {
  return focused;
}

const TEXT_INPUTS = new Set(["AndroidTextInput", "RCTSinglelineTextInputView", "RCTMultilineTextInputView"]);

/** Whether `node` is a text input's (RN's `TextInputState.isTextInput`). */
export function isTextInput(node: HostNode | null | undefined): boolean {
  return !!node && TEXT_INPUTS.has(node.viewName);
}

/** Blurs the focused text input, which hides the keyboard. */
export function blurFocusedInput(): void {
  focused?.dispatchCommand("blur", []);
}

/**
 * A text field whose text belongs to native (docs/textinput.md): typing changes it natively.
 * A controller (`onChangeUI`) decides it on the UI thread, in the keystroke's own task; JS
 * observes it (`onChangeText`, the handle) and writes it with commands (`setText`). Android
 * only for now (`AndroidTextInput`).
 */
export function TextInput(props: TextInputProps): JSX.Element {
  const node = createElement(
    Platform.OS === "android" ? "AndroidTextInput" : untrack(() => props.multiline) ? "RCTMultilineTextInputView" : "RCTSinglelineTextInputView",
  );
  const control = untrack(() => props.onChangeUI) ?? null;
  // The UI runtime (core's UI-thread layer, docs/architecture.md §6).
  const ui = getUILayerBridge();
  // The initial text, as in RN: read once, so a later value doesn't write over what's typed.
  const initial = untrack(() => props.defaultValue) ?? "";
  if (untrack(() => (props as { value?: unknown }).value) !== undefined) {
    devWarn(
      "SN_TEXT_INPUT_VALUE",
      "TextInput has no `value` prop, so it's ignored: native owns the text. Start it with `defaultValue`, follow it with `onChangeText`, refuse or rewrite keystrokes with `onChangeUI`, and change it from JS with the ref's `setText` (docs/textinput.md).",
    );
  }
  // JS's copy: as of the last event or write it has seen.
  let state: TextState = { text: initial, selection: { start: initial.length, end: initial.length }, composing: null };
  let eventCount = 0;
  let focusedNow = false;
  // Whether the UI side has this input (after its first commit).
  let onUIReady = false;

  /** JS's writes before the input exists natively: its starting text, through the controller. */
  const writeOnJS = (text: string | null, selection: { start: number; end?: number } | null): WriteResult => {
    const target = text ?? state.text;
    const next: TextState = {
      text: target,
      selection: selection
        ? clampSelection(selection, target.length)
        : text === null
          ? state.selection
          : defaultSelection(state, target, focusedNow),
      composing: null,
    };
    const out = control ? resolveControl(next, control(next, state, { source: "js" })) : next;
    if (out.text === state.text && sameSelection(out.selection, state.selection)) return { applied: true, ...out };
    if (node.shadow) {
      node.dispatchCommand("setTextAndSelection", [
        eventCount,
        out.text === state.text ? null : out.text,
        out.selection.start,
        out.selection.end,
      ]);
    } else {
      // Not created natively yet: it's the text it starts with.
      applyProps(node, { text: out.text } as ViewProps);
    }
    state = { text: out.text, selection: out.selection, composing: null };
    return { applied: true, text: out.text, selection: out.selection };
  };

  const write = (text: string | null, selection: { start: number; end?: number } | null): Promise<WriteResult> => {
    if (!onUIReady) return Promise.resolve(writeOnJS(text, selection));
    return ui.runAsync(writeOnUI, [node.tag, control, initial, text, selection, focusedNow, eventCount]).then((result) => {
      if (result.applied) state = { text: result.text, selection: result.selection, composing: result.text === state.text ? state.composing : null };
      return { applied: result.applied, text: result.text, selection: result.selection };
    });
  };

  const handle: TextInputHandle = {
    get text() {
      return state.text;
    },
    get selection() {
      return state.selection;
    },
    get composing() {
      return state.composing;
    },
    get focused() {
      return focusedNow;
    },
    isFocused: () => focusedNow,
    readText() {
      if (!onUIReady) return state;
      const read = ui.runSync(readOnUIInput, [node.tag, state, eventCount]);
      // JS has now seen these keystrokes: a write based on them isn't refused for them.
      eventCount = read.eventCount;
      return { text: read.text, selection: read.selection, composing: read.composing };
    },
    setText: (text, selection) => write(text, selection ?? null),
    setSelection: (start, end = start) => write(null, { start, end }),
    clear: () => write("", null),
    focus: () => {
      node.dispatchCommand("focus", []);
      retryKeyboard();
    },
    blur: () => node.dispatchCommand("blur", []),
  };

  // Retries a focus until the keyboard is up (FOCUS_RETRIES), while this input keeps focus.
  let blurs = 0;
  let retries: ReturnType<typeof setTimeout>[] = [];
  const stopRetries = () => {
    for (const timer of retries) clearTimeout(timer);
    retries = [];
  };
  const retryKeyboard = () => {
    stopRetries();
    const since = blurs;
    retries = FOCUS_RETRIES.map((ms) =>
      setTimeout(() => {
        if (Keyboard.isVisible() || blurs !== since || (focused !== null && focused !== node)) return stopRetries();
        node.dispatchCommand("focus", []);
      }, ms),
    );
  };
  onCleanup(stopRetries);
  // Native focuses an autoFocus input when it's attached; the keyboard may need the retries.
  if (untrack(() => props.autoFocus)) afterCommit(retryKeyboard);

  const host = forward(props, OWN);
  host.text = initial;
  host.mostRecentEventCount = 0;
  host.onFocus = (event: NativeSyntheticEvent) => {
    focused = node;
    focusedNow = true;
    props.onFocus?.(event as TextInputFocusEvent);
  };
  host.onBlur = (event: NativeSyntheticEvent) => {
    blurs++;
    focusedNow = false;
    if (focused === node) focused = null;
    props.onBlur?.(event as TextInputBlurEvent);
  };
  onCleanup(() => {
    if (focused === node) focused = null;
  });
  host.onChange = (event: NativeSyntheticEvent) => {
    const native = event.nativeEvent as unknown as TextInputChangeEventData;
    eventCount = native.eventCount;
    const before = state;
    if (onUIReady) {
      // What the controller left, on the UI side: read now, so it has this change (and any after it).
      const read = ui.runSync(readOnUIInput, [node.tag, state, eventCount]);
      eventCount = read.eventCount;
      state = { text: read.text, selection: read.selection, composing: read.composing };
      if (dev && read.kind === 0 && !setupReported) {
        setupReported = true;
        throw new Error(NOT_SOLID_INPUT);
      }
    } else {
      // Before the UI side has the input (an event can't come before its first commit).
      const length = native.text.length;
      state = { text: native.text, selection: native.selection ?? { start: length, end: length }, composing: null };
    }
    props.onChange?.(event as TextInputChangeEvent);
    if (state.text !== before.text || (state.composing === null) !== (before.composing === null)) {
      props.onChangeText?.(state.text, { composing: state.composing !== null, source: "keyboard" });
    }
  };
  // Read once: whether the input grows with its text.
  const grow = !!untrack(() => props.multiline);
  {
    host.onChangeUI = changeOnUI(control, grow, initial);
    host.onSelectionChangeUI = selectionOnUI(control, initial);
    host.onComposingEndUI = composingEndOnUI(control, initial);
    // On focus, before the first keystroke: core's Android library starts watching the text
    // when its composing range is first read, and a change only reaches the watchers that were
    // there when it started (a controller's correction is set from one: see SolidTextInputs).
    host.onFocusUI = focusOnUI;
    // The keyboard ended a word without changing the text (core's Android library sends it):
    // the controller may have rewritten it, and JS hears that the word is done.
    host.onComposingEnd = () => {
      if (!onUIReady) return;
      const before = state;
      const read = ui.runSync(readOnUIInput, [node.tag, state, eventCount]);
      eventCount = read.eventCount;
      state = { text: read.text, selection: read.selection, composing: read.composing };
      if (state.text !== before.text || (state.composing === null) !== (before.composing === null)) {
        props.onChangeText?.(state.text, { composing: state.composing !== null, source: "keyboard" });
      }
    };
  }
  const jsSelection = untrack(() => "onSelectionChange" in props);
  if (jsSelection) {
    host.onSelectionChange = (event: NativeSyntheticEvent) => {
      const next = (event.nativeEvent as unknown as { selection?: Selection }).selection;
      if (next) state = { ...state, selection: { start: next.start, end: next.end } };
      props.onSelectionChange?.(event as TextInputSelectionChangeEvent);
    };
  }
  applyProps(node, host as ViewProps);
  // The UI side follows cursor moves (for the controller, `readText` and writes that keep the
  // cursor): native sends them only when asked. Without a JS handler they stay on the UI thread.
  if (!jsSelection) enableNativeEvent(node, "onSelectionChange", true);
  afterCommit(() => {
    if (!node.shadow) return;
    void ui.runAsync(initOnUI, [node.tag, state.text, state.selection, control]);
    onUIReady = true;
  });
  onCleanup(() => void ui.runAsync(disposeOnUI, [node.tag]));
  const ref = untrack(() => props.ref);
  const refs = Array.isArray(ref) ? ref : ref ? [ref] : [];
  // A variable is made a callback by the compiler; anything else isn't one to call.
  for (const ref of refs) if (typeof ref === "function") ref(handle);
  return node;
}

function sameSelection(a: Selection, b: Selection): boolean {
  "worklet";
  return a.start === b.start && a.end === b.end;
}

/** A write's selection when none is given: with focus, the cursor carried over (kept at the end if it was there); else the end. */
function defaultSelection(now: TextState, text: string, focusedNow: boolean): Selection {
  "worklet";
  if (!focusedNow) return { start: text.length, end: text.length };
  // At the end (an empty input among them): it stays at the end.
  const { start, end } = now.selection;
  if (start === end && end === now.text.length) return { start: text.length, end: text.length };
  return { start: carryCursor(now.text, text, now.selection.start), end: carryCursor(now.text, text, now.selection.end) };
}

// The UI side: each input's state on the UI runtime, by tag, and its handlers. All worklets.

interface UIInput {
  text: string;
  selection: Selection;
  composing: Selection | null;
  /** The last change event's count: a write with it is refused if the user typed since. */
  eventCount: number;
  /** The last keystroke's own selection, before the controller: its selection event is ignored. */
  typed: Selection | null;
  /** The controller, for edits decided before they're applied (`__solidDecide`). */
  control?: TextControl | null;
  /**
   * The last decision made before an edit was applied: the change event with its text gets
   * its selection (the event's may be from before the selection was set).
   */
  decided?: { text: string; selection: Selection } | null;
  /**
   * Whether the view is core's own input (Android), asked at the first change: React Native's
   * own, when core's package isn't first in the app's packages, can't decide edits.
   */
  kind?: number;
}

/** What the UI graph (@vipierozan99/solid-native-animated) offers text inputs, by tag. */
interface UIText {
  writeText(tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean): number;
  composing(tag: number): [number, number] | null;
  textBusy(tag: number): boolean;
  /** Whether native runs the controller before an edit applies (`__solidDecide`): Android. */
  editsOwned?(): boolean;
  /** 1: core's own input; 0: React Native's (core's package isn't first); -1: unknown. */
  inputKind?(tag: number): number;
  relayout(tag: number): void;
}

function uiText(): UIText {
  "worklet";
  return (globalThis as unknown as { __solidUI: UIText }).__solidUI;
}

function uiInput(tag: number, initial: string): UIInput {
  "worklet";
  const all = ((globalThis as unknown as { __solidTextInputs?: Map<number, UIInput> }).__solidTextInputs ??= new Map());
  let input = all.get(tag);
  if (!input) {
    input = { text: initial, selection: { start: initial.length, end: initial.length }, composing: null, eventCount: 0, typed: null };
    all.set(tag, input);
  }
  return input;
}

/**
 * An edit, before it's applied (core's Android SolidEditText, through core's C++ module):
 * the input's controller decides it. Null: apply it as is. Either way the change event that
 * follows is this decision, not run again.
 */
function decideOnUI(tag: number, prev: TextState, next: TextState, edit: Edit | null, source: ChangeSource): { text: string; start: number; end: number } | null {
  "worklet";
  const input = (globalThis as unknown as { __solidTextInputs?: Map<number, UIInput> }).__solidTextInputs?.get(tag);
  if (!input?.control) return null;
  const out = resolveControl(next, input.control(next, prev, { source, edit }));
  input.decided = { text: out.text, selection: out.selection };
  if (out.text === next.text && sameSelection(out.selection, next.selection)) return null;
  return { text: out.text, start: out.selection.start, end: out.selection.end };
}

function initOnUI(tag: number, text: string, selection: Selection, control: TextControl | null): void {
  "worklet";
  const scope = globalThis as unknown as { __solidTextInputs?: Map<number, UIInput>; __solidDecide?: typeof decideOnUI };
  const all = (scope.__solidTextInputs ??= new Map());
  if (!all.has(tag)) all.set(tag, { text, selection, composing: null, eventCount: 0, typed: null });
  all.get(tag)!.control = control;
  scope.__solidDecide = decideOnUI;
}


function disposeOnUI(tag: number): void {
  "worklet";
  (globalThis as unknown as { __solidTextInputs?: Map<number, UIInput> }).__solidTextInputs?.delete(tag);
}

function readOnUIInput(tag: number, fallback: TextState, eventCount: number): TextState & { eventCount: number; kind?: number } {
  "worklet";
  const input = (globalThis as unknown as { __solidTextInputs?: Map<number, UIInput> }).__solidTextInputs?.get(tag);
  if (!input) return { ...fallback, eventCount };
  return { text: input.text, selection: input.selection, composing: input.composing, eventCount: Math.max(eventCount, input.eventCount), kind: input.kind };
}

function focusOnUI(_event: unknown, info: { tag: number }) {
  "worklet";
  uiText().composing(info.tag);
}

function composingOf(ui: UIText, tag: number): Selection | null {
  "worklet";
  const range = ui.composing(tag);
  return range ? { start: range[0], end: range[1] } : null;
}

/**
 * A JS write, on the UI runtime (a main-thread task of its own, between keystrokes): through
 * the controller, then to native now. `seen` is the last change JS had seen when it wrote (RN's
 * rule): a keystroke JS hadn't seen refuses it, here or in native, so a write based on old text
 * never overwrites newer typing. The result goes back to JS.
 */
function writeOnUI(
  tag: number,
  control: TextControl | null,
  initial: string,
  text: string | null,
  selection: { start: number; end?: number } | null,
  focusedNow: boolean,
  seen: number,
): WriteResult {
  "worklet";
  const ui = uiText();
  const input = uiInput(tag, initial);
  const now: TextState = { text: input.text, selection: input.selection, composing: input.composing };
  const target = text ?? now.text;
  const next: TextState = {
    text: target,
    selection: selection ? clampSelection(selection, target.length) : text === null ? now.selection : defaultSelection(now, target, focusedNow),
    composing: composingOf(ui, tag),
  };
  if (seen < input.eventCount) return { applied: false, text: now.text, selection: now.selection };
  const out = control ? resolveControl(next, control(next, now, { source: "js", edit: diffEdit(now.text, target) })) : { text: next.text, selection: next.selection };
  if (out.text === now.text && sameSelection(out.selection, now.selection)) return { applied: true, text: now.text, selection: now.selection };
  const textChanged = out.text !== now.text;
  const result = ui.writeText(tag, seen, textChanged ? out.text : null, out.selection.start, out.selection.end, next.composing !== null && textChanged, false);
  if (result !== 1) return { applied: false, text: now.text, selection: now.selection };
  input.text = out.text;
  input.selection = out.selection;
  if (textChanged) input.composing = null;
  return { applied: true, text: out.text, selection: out.selection };
}

/**
 * The change handler on the UI thread, in the keystroke's task. Where native owns the edit
 * (Android: the controller decided it before it applied, `decideOnUI`), it keeps the UI side's
 * state. Elsewhere it runs the controller and writes its result back natively, right after the
 * keystroke (before the frame is drawn); a result that changes the text while the keyboard
 * composes a word ends the word first. For a growing (multiline) input, lays it out again
 * before the next frame, so a new line doesn't show at the old height first.
 */
function changeOnUI(control: TextControl | null, grow: boolean, initial: string) {
  return (event: TextInputChangeEventData, info: { tag: number }) => {
    "worklet";
    const ui = uiText();
    if (grow) ui.relayout(info.tag);
    const input = uiInput(info.tag, initial);
    const length = event.text.length;
    const typed = event.selection ? { start: event.selection.start, end: event.selection.end } : { start: length, end: length };
    const next: TextState = { text: event.text, selection: typed, composing: composingOf(ui, info.tag) };
    const prev: TextState = { text: input.text, selection: input.selection, composing: input.composing };
    input.eventCount = event.eventCount;
    input.typed = typed;
    if (input.kind === undefined) input.kind = ui.inputKind?.(info.tag) ?? -1;
    // React Native's own input (the app's setup: see NOT_SOLID_INPUT) applies edits as they come:
    // the controller corrects them after, as on iOS.
    if (ui.editsOwned?.() && input.kind !== 0) {
      // Decided already: what it gave. (A decision native applies after the edit, outside
      // its range, comes as two events: the edit's text, then the decision's.)
      const decided = input.decided;
      const isDecided = decided?.text === event.text;
      if (isDecided) input.decided = null;
      input.text = event.text;
      input.selection = isDecided ? decided!.selection : typed;
      input.composing = next.composing;
      return;
    }
    const out = control ? resolveControl(next, control(next, prev, { source: "keyboard", edit: diffEdit(prev.text, next.text) })) : { text: next.text, selection: next.selection };
    const textChanged = out.text !== next.text;
    const endComposing = next.composing !== null && textChanged;
    input.text = out.text;
    input.selection = out.selection;
    input.composing = endComposing ? null : next.composing;
    if (textChanged || !sameSelection(out.selection, next.selection)) {
      ui.writeText(info.tag, event.eventCount, textChanged ? out.text : null, out.selection.start, out.selection.end, endComposing, true);
    }
  };
}

/**
 * The keyboard ended its word without changing the text (`finishComposingText`: a tap
 * elsewhere, the keyboard closing). No change event comes, so this runs the controller then: a
 * controller that waited for the word (`upperCase`) gets it, finished.
 */
function composingEndOnUI(control: TextControl | null, initial: string) {
  return (_event: unknown, info: { tag: number }) => {
    "worklet";
    const ui = uiText();
    const input = uiInput(info.tag, initial);
    if (input.composing === null) return;
    const prev: TextState = { text: input.text, selection: input.selection, composing: input.composing };
    input.composing = null;
    // Where native owns the edit, the word's end was decided (finishComposingText).
    if (!control || (ui.editsOwned?.() && input.kind !== 0)) return;
    const next: TextState = { text: input.text, selection: input.selection, composing: null };
    const out = resolveControl(next, control(next, prev, { source: "keyboard" }));
    const textChanged = out.text !== next.text;
    if (!textChanged && sameSelection(out.selection, next.selection)) return;
    input.text = out.text;
    input.selection = out.selection;
    ui.writeText(info.tag, input.eventCount, textChanged ? out.text : null, out.selection.start, out.selection.end, false, true);
  };
}

/**
 * Cursor moves on the UI thread: a tap, a drag, the keyboard's arrows. Runs the controller (a
 * move it doesn't like is moved again), and keeps the UI side's selection current. A
 * keystroke's own selection event and a write's are skipped: the change handler and the write
 * already account for them.
 */
function selectionOnUI(control: TextControl | null, initial: string) {
  return (event: { selection?: Selection }, info: { tag: number }) => {
    "worklet";
    if (!event.selection) return;
    const ui = uiText();
    if (ui.textBusy(info.tag)) return;
    const input = uiInput(info.tag, initial);
    const selection = { start: event.selection.start, end: event.selection.end };
    if (sameSelection(selection, input.selection)) return;
    if (input.typed && sameSelection(selection, input.typed)) {
      input.typed = null;
      return;
    }
    input.typed = null;
    const next: TextState = { text: input.text, selection, composing: composingOf(ui, info.tag) };
    const prev: TextState = { text: input.text, selection: input.selection, composing: input.composing };
    input.selection = selection;
    input.composing = next.composing;
    if (!control) return;
    const out = resolveControl(next, control(next, prev, { source: "keyboard", edit: null }));
    const textChanged = out.text !== next.text;
    if (!textChanged && sameSelection(out.selection, selection)) return;
    const endComposing = next.composing !== null && textChanged;
    input.text = out.text;
    input.selection = out.selection;
    if (endComposing) input.composing = null;
    ui.writeText(info.tag, input.eventCount, textChanged ? out.text : null, out.selection.start, out.selection.end, endComposing, true);
  };
}
