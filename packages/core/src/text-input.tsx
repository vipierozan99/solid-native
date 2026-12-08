import { onCleanup, untrack } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import { devWarn, afterCommit, createElement, effect, type HostNode, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { applyProps, type Style, type ViewProps } from "./index";
import { forward } from "./forward";
import { Keyboard } from "./keyboard";
import type { ImageStyle, StyleProp, TextStyle } from "./style";


/** What a `TextInput`'s `ref` receives: commands, since native owns the text. */
export interface TextInputHandle {
  /** The text as of the last change JS has seen (formatted), or the last `setText`. */
  readonly text: string;
  /**
   * The selection as of the last change or selection event JS has seen, or the last write.
   * Selection events only come with an `onSelectionChange` or `selection` prop.
   */
  readonly selection: Selection;
  /** Replaces the text (through `format`, if any); the cursor goes to the end unless given. */
  setText(text: string, selection?: { start: number; end?: number }): void;
  setSelection(start: number, end?: number): void;
  clear(): void;
  focus(): void;
  blur(): void;
}

export interface Selection {
  start: number;
  end: number;
}

/** A change event's `nativeEvent`. */
export interface TextInputChangeEvent {
  text: string;
  eventCount: number;
  selection?: { start: number; end: number };
}

export interface TextInputProps extends Omit<ViewProps, "ref"> {
  /** The initial text. There's no `value`: native owns the text (see `setText`). */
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
  style?: StyleProp<TextStyle>;
  /**
   * A worklet from the typed text to the text to show, run on the UI thread in the change
   * callback: the formatted text is what gets drawn, the raw keystroke never is. It must be
   * pure (it runs again on JS for `onChangeText`) and give the same result when run on its own
   * output. The cursor goes after `format(text before the cursor)`. Needs
   * @vipierozan99/solid-native-animated in the app (it owns the UI thread); without it, JS corrects the text,
   * a frame or more late. Read once, when the input is created.
   */
  format?: (text: string) => string;
  /** The text after each change, formatted. */
  onChangeText?: (text: string) => void;
  onChange?: (event: NativeSyntheticEvent) => void;
  onFocus?: (event: NativeSyntheticEvent) => void;
  onBlur?: (event: NativeSyntheticEvent) => void;
  onSubmitEditing?: (event: NativeSyntheticEvent) => void;
  onEndEditing?: (event: NativeSyntheticEvent) => void;
  /** `nativeEvent.selection` is `{ start, end }`. */
  onSelectionChange?: (event: NativeSyntheticEvent) => void;
  /**
   * The selection to set: sent to native when it changes (and when the input is created), as
   * `setSelection` would. Not held: the user moves the cursor freely afterwards. `end`
   * defaults to `start`.
   */
  selection?: { start: number; end?: number };
  /**
   * A key typed on the soft keyboard (`nativeEvent.key`: the character, `Backspace` or
   * `Enter`), before the text changes. Android sends it only for soft keyboards.
   */
  onKeyPress?: (event: NativeSyntheticEvent) => void;
  /**
   * The content's size (`nativeEvent.contentSize`: `{ width, height }`, dp), when it changes.
   * A `multiline` input without a fixed `height` grows with its text by itself (natively,
   * between `minHeight` and `maxHeight`); this is for following it from JS.
   */
  onContentSizeChange?: (event: NativeSyntheticEvent) => void;
  ref?: (handle: TextInputHandle) => void;
}

const OWN = new Set(["children", "ref", "defaultValue", "format", "onChangeText", "onChange", "onChangeUI", "selection", "onSelectionChange", "onFocus", "onBlur"]);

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
 * A text field whose text belongs to native (architecture §7): typing changes it natively, and
 * JS reads it from `onChangeText` and writes it with commands (`ref` → `setText`), not a
 * controlled `value`. `format` reshapes it on the UI thread before it's drawn. Android only
 * for now (`AndroidTextInput`).
 */
export function TextInput(props: TextInputProps): JSX.Element {
  const node = createElement(
    Platform.OS === "android" ? "AndroidTextInput" : props.multiline ? "RCTMultilineTextInputView" : "RCTSinglelineTextInputView",
  );
  const format = props.format;
  // The initial text, as in RN: read once, so a later value doesn't write over what's typed.
  const initial = untrack(() => props.defaultValue) ?? "";
  let text = format ? format(initial) : initial;
  let eventCount = 0;
  let selection: Selection = { start: text.length, end: text.length };

  const command = (value: string | null, start: number, end: number) => {
    selection = { start, end };
    node.dispatchCommand("setTextAndSelection", [eventCount, value, start, end]);
  };
  const handle: TextInputHandle = {
    get text() {
      return text;
    },
    get selection() {
      return selection;
    },
    setText(next, selection) {
      text = format ? format(next) : next;
      const start = selection?.start ?? text.length;
      command(text, start, selection?.end ?? start);
    },
    setSelection: (start, end = start) => command(null, start, end),
    clear: () => handle.setText(""),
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
  host.text = text;
  host.mostRecentEventCount = 0;
  host.onFocus = (event: NativeSyntheticEvent) => {
    focused = node;
    props.onFocus?.(event);
  };
  host.onBlur = (event: NativeSyntheticEvent) => {
    blurs++;
    if (focused === node) focused = null;
    props.onBlur?.(event);
  };
  onCleanup(() => {
    if (focused === node) focused = null;
  });
  host.onChange = (event: NativeSyntheticEvent) => {
    const native = event.nativeEvent as unknown as TextInputChangeEvent;
    eventCount = native.eventCount;
    const raw = native.text;
    text = format ? format(raw) : raw;
    if (native.selection) {
      // Where format puts the cursor (changeOnUI), so it matches what's drawn.
      const at = (i: number) => (format ? Math.min(format(raw.slice(0, i)).length, text.length) : i);
      selection = { start: at(native.selection.start), end: at(native.selection.end) };
    }
    // No UI thread to format on: correct it from here, after the raw text has been drawn.
    if (format && text !== raw && !onUI(node)) {
      const cursor = Math.min(format(raw.slice(0, native.selection?.end ?? raw.length)).length, text.length);
      command(text, cursor, cursor);
    }
    props.onChange?.(event);
    props.onChangeText?.(text);
  };
  // Read once, like format: whether the input grows with its text.
  const grow = !!props.multiline;
  if (format || grow) host.onChangeUI = changeOnUI(format, grow);
  // Selection events cost a JS event per cursor move: only when they're asked for.
  if ("onSelectionChange" in props || "selection" in props) {
    host.onSelectionChange = (event: NativeSyntheticEvent) => {
      const next = (event.nativeEvent as unknown as { selection?: Selection }).selection;
      if (next) selection = { start: next.start, end: next.end };
      props.onSelectionChange?.(event);
    };
  }
  applyProps(node, host as ViewProps);
  // The selection prop: sent when its value changes (not on a new object with the same
  // value), once the input exists natively.
  let sentSelection: string | undefined;
  effect(
    () => {
      const wanted = props.selection;
      return wanted ? `${wanted.start},${wanted.end ?? wanted.start}` : undefined;
    },
    (key: string | undefined) => {
      if (key === undefined || key === sentSelection) return;
      sentSelection = key;
      const [start, end] = key.split(",").map(Number) as [number, number];
      afterCommit(() => command(null, start, end));
    },
  );
  if (format && !onUI(node)) {
    devWarn("SN_TEXT_INPUT_FORMAT_ON_JS", "TextInput: format runs on JS, after the raw text is drawn. Import @vipierozan99/solid-native-animated in the app's entry to run it on the UI thread.");
  }
  props.ref?.(handle);
  return node;
}

/** Whether the node's `onChangeUI` went to a UI thread (@vipierozan99/solid-native-animated is loaded). */
function onUI(node: HostNode): boolean {
  return node.uiEvents?.has("onChangeUI") ?? false;
}

interface UIThread {
  setText(tag: number, count: number, text: string, start: number, end: number): void;
  relayout(tag: number): void;
}

/**
 * The change handler on the UI thread: runs `format` and writes the result back natively, and
 * for a growing (multiline) input, lays it out again before the next frame is drawn, so the
 * new line doesn't show at the old height first.
 */
function changeOnUI(format: ((text: string) => string) | undefined, grow: boolean) {
  return (event: TextInputChangeEvent, info: { tag: number }) => {
    "worklet";
    const ui = (globalThis as unknown as { __solidUI: UIThread }).__solidUI;
    if (grow) ui.relayout(info.tag);
    if (!format) return;
    const out = format(event.text);
    if (out === event.text) return;
    const end = event.selection ? event.selection.end : event.text.length;
    const cursor = Math.min(format(event.text.slice(0, end)).length, out.length);
    ui.setText(info.tag, event.eventCount, out, cursor, cursor);
  };
}
