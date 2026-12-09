/**
 * Worklets that reach a node's view from the UI thread through a {@link UIRef}: Reanimated's
 * `measure`, `scrollTo` and `dispatchCommand`. They run on the UI runtime; from JS, use the host
 * node's own `measure` and `dispatchCommand` (`ref.node`).
 */
import type { UIRef, UIRefTarget } from "./core";
import type { MeasuredLayout, UIHost } from "@vipierozan99/solid-native-core/ui";

export type { MeasuredLayout } from "@vipierozan99/solid-native-core/ui";

/**
 * The node's layout now, in the shadow tree the UI thread last committed (so animated layout
 * and transforms show): `x`, `y` relative to its parent, `pageX`, `pageY` to its surface, in dp.
 * Null while the ref's node isn't mounted. In a memo, it's tracked on the ref, not the layout.
 */
export function measure(ref: UIRef): MeasuredLayout | null {
  "worklet";
  const current = (ref as unknown as () => UIRefTarget)();
  if (!current) return null;
  return (globalThis as unknown as { __solidUI: UIHost }).__solidUI.measure(current.target);
}

/** Sends a view command to the ref's view from the UI thread, as `HostNode.dispatchCommand` does from JS. */
export function dispatchCommand(ref: UIRef, name: string, args: unknown[] = []): void {
  "worklet";
  const current = (ref as unknown as () => UIRefTarget)();
  if (current) (globalThis as unknown as { __solidUI: UIHost }).__solidUI.command(current.target, name, args);
}

// After dispatchCommand: the worklets plugin turns worklet declarations into constants, which
// aren't hoisted, and a worklet captures what it uses when it's defined.
/** Scrolls the ref's scroll view (or `List`'s) to `x`, `y` (dp), from the UI thread, at the next frame. */
export function scrollTo(ref: UIRef, x: number, y: number, animated: boolean): void {
  "worklet";
  dispatchCommand(ref, "scrollTo", [x, y, animated]);
}
