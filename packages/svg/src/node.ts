import { untrack } from "solid-js";
import { createElement, effect, insert, ref, registerViewProps, setProp, type HostNode, type JSX } from "@vipierozan99/solid-native-renderer";
import type { Props } from "./extract";
import { createPress, type PressProps } from "./press";
import { UIMemos, withUIMemos } from "./ui";

const registered = new Set<string>();

/** Whether two extracted values are the same: brushes and matrices are rebuilt on each run. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!same((a as Props)[k], (b as Props)[k])) return false;
  return true;
}

/**
 * A react-native-svg native node (`RNSVGPath`, …) whose native props `build` computes from the
 * component's props. It reruns when a prop it read changes, and only the native props whose
 * values changed are sent. Press props (`onPress`, …) make it respond to touches (./press.ts).
 */
export function svgNode(
  viewName: string,
  props: { ref?: HostNode | ((node: HostNode) => void) } & PressProps,
  build: () => Props,
  children?: () => unknown,
): JSX.Element {
  if (!registered.has(viewName)) {
    registered.add(viewName);
    // `color` (for `currentColor`) is a color like View's; fill and stroke come processed.
    registerViewProps(viewName, { colors: ["color"] });
  }
  const node = createElement(viewName);
  const press = createPress(props);
  const memos = new UIMemos();
  const withPress = () => {
    const out = withUIMemos(memos, build);
    press(out);
    return out;
  };
  effect(withPress, (next: Props, prev?: Props) => {
    for (const key in next) {
      if (!same(next[key], prev?.[key])) setProp(node, key, next[key], prev?.[key]);
    }
    if (prev) for (const key in prev) if (!(key in next) && prev[key] !== undefined) setProp(node, key, undefined, prev[key]);
  });
  if (children) insert(node, children);
  // Read once, as a ref is: untracked, or a spread's props (a merge) warn about the read.
  const setRef = untrack(() => props.ref);
  if (typeof setRef === "function") ref(() => setRef, node);
  return node as unknown as JSX.Element;
}
