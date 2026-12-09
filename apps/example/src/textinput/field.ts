import { createEffect, createSignal, untrack } from "solid-js";
import type { TextInputHandle } from "@vipierozan99/solid-native-core";

/**
 * What a form library would build on TextInput's primitives (docs/textinput.md, "Forms backed
 * by a server"): a field that follows a server value without writing over the user's edits.
 * Not part of core; here to check that the primitives are enough.
 *
 * Each field keeps a base, the last server value it agreed with. When the server's value
 * changes: not edited (or not since it was saved), the input takes it; edited, and the server
 * now has the user's text or what was saved, the base moves; otherwise, a conflict.
 */
export function createField(source: () => string) {
  let input: TextInputHandle | undefined;
  const [text, setText] = createSignal<string | undefined>(undefined);
  const [base, setBase] = createSignal<string | undefined>(undefined);
  const [theirs, setTheirs] = createSignal<string | undefined>(undefined);
  let sent: string | undefined;

  // The one JS → native write: explicit, and the base moves only if native took it.
  const write = async (value: string) => {
    if (!input) return;
    const result = await input.setText(value);
    if (result.applied) {
      setBase(result.text);
      setText(result.text);
      setTheirs(undefined);
    }
    // Not applied: the user typed first. Their change keeps the field edited against the old
    // base, and the next server value is merged again.
  };

  createEffect(source, (remote) => {
    const b = untrack(base);
    const local = untrack(text);
    if (b === undefined) {
      // The first value: the input was created with it (defaultValue).
      setBase(remote);
      return;
    }
    if (remote === b) return;
    // Not edited, or not since it was saved (the server may have normalized it): take it.
    if (local === undefined || local === b || local === sent) return void write(remote);
    // The server has what the user has, or what was saved before they typed more: agreed.
    if (remote === local || remote === sent) return void setBase(remote);
    setTheirs(remote);
  });

  return {
    props: {
      ref: (handle: TextInputHandle) => (input = handle),
      get defaultValue() {
        return source();
      },
      onChangeText: (value: string) => setText(value),
    },
    text: () => text() ?? base() ?? "",
    base,
    dirty: () => text() !== undefined && text() !== base(),
    conflict: theirs,
    accept: () => {
      const value = theirs();
      if (value !== undefined) void write(value);
    },
    reset: () => {
      const value = base();
      if (value !== undefined) void write(value);
    },
    /** The current text was saved: the server echoing it back isn't a conflict. */
    sent: () => void (sent = text()),
  };
}
