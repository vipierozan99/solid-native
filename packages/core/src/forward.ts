import { untrack } from "solid-js";

/**
 * `props` without `omit`, plus `extra`: each prop a getter that reads it from `props` when
 * read, so a dynamic prop (a getter in compiled JSX, or a spread's merge) stays reactive.
 * Object spread would read it once.
 */
export function forward<P extends object>(props: P, omit: ReadonlySet<string>, extra: object = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Which props there are, read once (a spread's keys are a computed: untracked, on purpose).
  for (const key of untrack(() => Object.keys(props))) {
    // Not the descriptor: a merged props object (a spread) reads the value to give it, here,
    // untracked.
    if (!omit.has(key)) Object.defineProperty(out, key, { get: () => (props as Record<string, unknown>)[key], enumerable: true, configurable: true });
  }
  for (const key of Object.keys(extra)) Object.defineProperty(out, key, Object.getOwnPropertyDescriptor(extra, key)!);
  return out;
}
