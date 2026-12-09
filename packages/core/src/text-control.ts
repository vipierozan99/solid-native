// A text input's controller (docs/textinput.md, "Proposed: control on the UI thread"): the
// worklet that decides the text in the keystroke's own task, and the ready-made ones. All of
// it runs on the UI runtime (and on JS when the app has none), so everything here is a worklet.

/** A selection; `start === end` is a cursor. */
export interface Selection {
  start: number;
  end: number;
}

/** A text input's state, as a controller sees it. */
export interface TextState {
  text: string;
  selection: Selection;
  /** The keyboard's word in progress (underlined, or a pinyin or kana draft), or null. */
  composing: Selection | null;
}

/** Where a change came from: the keyboard (typing, a paste, autofill), or a JS write (`setText`). */
export interface ChangeInfo {
  source: "keyboard" | "js";
}

/**
 * What a controller returns: nothing to accept the change, a string to replace the text (the
 * cursor is carried over, see {@link carryCursor}), `{ text?, selection? }` to set either, or
 * `prev` to refuse the change.
 */
export type ControlResult = void | undefined | string | { text?: string; selection?: { start: number; end?: number } };

/**
 * A controller: runs on the UI thread for every change before it's drawn (a keystroke, a
 * cursor move, a JS write) and decides the text. Must be a worklet, read UI values (not
 * signals), and give the same result run again on its own output.
 */
export type TextControl = (next: TextState, prev: TextState, info: ChangeInfo) => ControlResult;

/**
 * Where a cursor at `at` in `from` goes when `from` becomes `to`. The same length (a case
 * change): it keeps its index. Otherwise the unchanged start and end of the two are found: a
 * cursor in the unchanged start keeps its index, one in the unchanged end its distance from
 * the end, one in the changed middle goes to the end of what replaced it.
 */
export function carryCursor(from: string, to: string, at: number): number {
  "worklet";
  if (from.length === to.length) return Math.min(at, to.length);
  const shorter = Math.min(from.length, to.length);
  let head = 0;
  while (head < shorter && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < shorter - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  if (at <= head) return at;
  if (at >= from.length - tail) return to.length - (from.length - at);
  return to.length - tail;
}

/** `selection` within a text of `length`, start before end; `end` defaults to `start`. */
export function clampSelection(selection: { start: number; end?: number }, length: number): Selection {
  "worklet";
  const start = Math.max(0, Math.min(selection.start, length));
  const end = Math.max(0, Math.min(selection.end ?? selection.start, length));
  return start <= end ? { start, end } : { start: end, end: start };
}

/** A controller's result applied to `next`: the text and selection to show. */
export function resolveControl(next: TextState, result: ControlResult): { text: string; selection: Selection } {
  "worklet";
  if (result === undefined || result === null) return { text: next.text, selection: next.selection };
  if (typeof result === "string") {
    return {
      text: result,
      selection: {
        start: carryCursor(next.text, result, next.selection.start),
        end: carryCursor(next.text, result, next.selection.end),
      },
    };
  }
  const text = typeof result.text === "string" ? result.text : next.text;
  if (result.selection) return { text, selection: clampSelection(result.selection, text.length) };
  return {
    text,
    selection: {
      start: carryCursor(next.text, text, next.selection.start),
      end: carryCursor(next.text, text, next.selection.end),
    },
  };
}

/** Runs controllers in order, each on what the one before it left. */
export function chain(...controls: TextControl[]): TextControl {
  return (next, prev, info) => {
    "worklet";
    let state = next;
    for (let i = 0; i < controls.length; i++) {
      const out = resolveControl(state, controls[i]!(state, prev, info));
      state = { text: out.text, selection: out.selection, composing: next.composing };
    }
    return { text: state.text, selection: state.selection };
  };
}

/**
 * Keeps only the characters `allowed` matches (tested one at a time), at once: a forbidden
 * character never shows, which ends a composing word.
 */
export function filter(allowed: RegExp): TextControl {
  // A RegExp's source and flags, made again inside: plain strings cross to the UI runtime.
  const source = allowed.source;
  const flags = allowed.flags.replace("g", "");
  return (next) => {
    "worklet";
    const test = new RegExp(source, flags);
    let out = "";
    for (let i = 0; i < next.text.length; i++) if (test.test(next.text[i]!)) out += next.text[i];
    return out === next.text ? undefined : out;
  };
}

/**
 * Capital letters. Waits for the keyboard's word in progress (it shows as typed, underlined,
 * until done): pair with `autoCapitalize="characters"` so the keyboard composes in capitals.
 */
export const upperCase: TextControl = (next) => {
  "worklet";
  if (next.composing) return undefined;
  const out = next.text.toUpperCase();
  return out === next.text ? undefined : out;
};

/**
 * At most `limit` characters (a number, or a UI value read on each change): what goes over is
 * dropped from just before the cursor, which is what was typed or pasted.
 */
export function maxLength(limit: number | (() => number)): TextControl {
  return (next) => {
    "worklet";
    const max = typeof limit === "function" ? limit() : limit;
    const over = next.text.length - max;
    if (over <= 0) return undefined;
    const cut = Math.max(0, next.selection.end - over);
    const text = next.text.slice(0, cut) + next.text.slice(next.selection.end);
    if (text.length > max) return { text: text.slice(0, max), selection: { start: Math.min(cut, max) } };
    return { text, selection: { start: cut } };
  };
}

/** A mask's controller, with `unmask` to get the characters typed back from its text. */
export interface MaskControl extends TextControl {
  /** The characters in the mask's slots: `"5551234567"` for `"(555) 123-4567"`. */
  unmask(text: string): string;
}

/**
 * A mask: `9` a digit, `a` a letter, `*` either; anything else is shown as is
 * (`"(999) 999-9999"`). The cursor stays among the characters typed: it goes after as many of
 * them as were before it. Backspace over a separator deletes the character before it, so the
 * separator never traps the cursor. Acts at once (a wrong character never shows).
 */
export function mask(pattern: string): MaskControl {
  const control = ((next: TextState, prev: TextState) => {
    "worklet";
    const isSlot = (c: string) => c === "9" || c === "a" || c === "*";
    const fits = (slot: string, c: string) =>
      slot === "9" ? c >= "0" && c <= "9" : slot === "a" ? c.toLowerCase() !== c.toUpperCase() : /[0-9A-Za-z]/.test(c);
    let lead = 0;
    while (lead < pattern.length && !isSlot(pattern[lead]!)) lead++;
    const prefix = pattern.slice(0, lead);
    let text = next.text;
    let cursor = next.selection.end;
    // Backspace that removed only a separator: remove the typed character before it too.
    if (
      prev.text.length - text.length === 1 &&
      prev.text.slice(0, cursor) + prev.text.slice(cursor + 1) === text &&
      cursor < pattern.length &&
      !isSlot(pattern[cursor]!)
    ) {
      let before = cursor - 1;
      while (before >= 0 && !(before < pattern.length && isSlot(pattern[before]!))) before--;
      if (before >= 0) {
        text = text.slice(0, before) + text.slice(before + 1);
        cursor = before;
      }
    }
    // The characters typed (a leading separator run is the mask's, not the user's), and how
    // many of them come before the cursor.
    let start = 0;
    if (prefix.length > 0 && text.startsWith(prefix)) start = prefix.length;
    const typed: string[] = [];
    let beforeCursor = 0;
    for (let i = start; i < text.length; i++) {
      const c = text[i]!;
      if (/[0-9A-Za-z]/.test(c) || c.toLowerCase() !== c.toUpperCase()) {
        typed.push(c);
        if (i < cursor) beforeCursor++;
      }
    }
    // Fill the slots in order; a character that fits no slot is dropped. The cursor goes
    // right after the last character that was before it.
    let out = "";
    let used = 0;
    let at = 0;
    for (let p = 0; p < pattern.length && used < typed.length; p++) {
      const slot = pattern[p]!;
      if (!isSlot(slot)) {
        out += slot;
        continue;
      }
      while (used < typed.length && !fits(slot, typed[used]!)) {
        if (used < beforeCursor) beforeCursor--;
        typed.splice(used, 1);
      }
      if (used >= typed.length) break;
      out += typed[used];
      used++;
      if (used === beforeCursor) at = out.length;
    }
    // Separators after the last character typed go (and a lone prefix, with nothing typed).
    while (out.length > 0 && !isSlot(pattern[out.length - 1]!)) out = out.slice(0, -1);
    at = Math.min(at, out.length);
    if (out === next.text && at === next.selection.start && at === next.selection.end) return undefined;
    return { text: out, selection: { start: at } };
  }) as unknown as MaskControl;
  control.unmask = (text: string) => {
    let out = "";
    for (let i = 0; i < text.length && i < pattern.length; i++) {
      const slot = pattern[i]!;
      if (slot === "9" || slot === "a" || slot === "*") out += text[i];
    }
    return out;
  };
  return control;
}
