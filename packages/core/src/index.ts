import { $PROXY } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import {
  createElement,
  effect,
  insert,
  ref,
  setProp,
  spread,
  type HostNode,
  type JSX,
  type NativeSyntheticEvent,
} from "@solid-native/renderer";

export type { NativeSyntheticEvent } from "@solid-native/renderer";

// TODO: typed style objects; M1 passes styles through to Fabric's prop parsers.
export type Style = Record<string, unknown> | false | null | undefined | Style[];

export interface ViewProps {
  style?: Style;
  testID?: string;
  children?: JSX.Element;
  onLayout?: (event: NativeSyntheticEvent) => void;
  onTouchStart?: (event: NativeSyntheticEvent) => void;
  onTouchMove?: (event: NativeSyntheticEvent) => void;
  onTouchEnd?: (event: NativeSyntheticEvent) => void;
  onTouchCancel?: (event: NativeSyntheticEvent) => void;
  [prop: string]: unknown;
}

export function View(props: ViewProps): JSX.Element {
  const node = createElement("RCTView");
  applyProps(node, props);
  return node;
}

export interface TextProps extends ViewProps {
  numberOfLines?: number;
}

/**
 * Nested `<Text>` must be `RCTVirtualText` (a span inside the outer paragraph), like RN's
 * `TextAncestorContext`. The host tree decides that when the node is inserted under a text
 * container (`insertNode` in @solid-native/renderer), so `Text` needs no context provider.
 * Raw strings are only legal under either of them.
 */
export function Text(props: TextProps): JSX.Element {
  const node = createElement("RCTText");
  applyProps(node, props);
  return node;
}

export interface ScrollViewProps extends ViewProps {
  horizontal?: boolean;
  /** Style of the content view, which holds the children. */
  contentContainerStyle?: Style;
  onScroll?: (event: NativeSyntheticEvent) => void;
}

/**
 * RN's `ScrollView` host structure: a scroll view (`RCTScrollView`, or on Android
 * `AndroidHorizontalScrollView` when horizontal) holding one content view, with RN's base styles.
 * Other props go to the scroll view as they are. No JS-side features yet (sticky headers,
 * keyboard handling, `scrollTo`).
 */
export function ScrollView(props: ScrollViewProps): JSX.Element {
  const horizontal = !!props.horizontal;
  const android = Platform.OS === "android";
  const scroll = createElement(horizontal && android ? "AndroidHorizontalScrollView" : "RCTScrollView");
  const content = createElement(horizontal && android ? "AndroidHorizontalScrollContentView" : "RCTScrollContentView");
  const outer: ViewProps = {};
  for (const key of Object.keys(props)) {
    if (key === "children" || key === "contentContainerStyle" || key === "style" || key === "horizontal") continue;
    Object.defineProperty(outer, key, Object.getOwnPropertyDescriptor(props, key)!);
  }
  Object.defineProperty(outer, "style", {
    enumerable: true,
    get: () => [horizontal ? BASE_HORIZONTAL : BASE_VERTICAL, props.style],
  });
  if (horizontal) outer.horizontal = true;
  applyProps(scroll, outer);
  applyProps(content, {
    collapsable: false,
    get style() {
      return [horizontal ? CONTENT_HORIZONTAL : null, props.contentContainerStyle];
    },
    get children() {
      return props.children;
    },
  });
  insert(scroll, content);
  return scroll;
}

const BASE_VERTICAL = { flexGrow: 1, flexShrink: 1, flexDirection: "column", overflow: "scroll" };
const BASE_HORIZONTAL = { flexGrow: 1, flexShrink: 1, flexDirection: "row", overflow: "scroll" };
const CONTENT_HORIZONTAL = { flexDirection: "row" };

/**
 * Like the renderer's `spread`, but cheaper for the props compiled JSX passes: a plain object
 * whose static props are data properties and whose dynamic props are getters. Static props are
 * set once, with no reactive node; dynamic ones share one effect; children get one `insert`
 * only if they are dynamic. A `spread` sets up an effect even when nothing can change, which
 * was most of the cost of creating a list row (docs/benchmark.md). Merged or proxied props
 * (`<View {...rest} />`) can gain keys later, so they still go through `spread`.
 */
export function applyProps(node: HostNode, props: ViewProps): void {
  if ($PROXY in props) {
    spread(node, props);
    return;
  }
  let dynamic: string[] | undefined;
  for (const key of Object.keys(props)) {
    const desc = Object.getOwnPropertyDescriptor(props, key)!;
    if (key === "children") insert(node, desc.get ? () => props.children : desc.value);
    else if (key === "ref") ref(() => props.ref as (node: HostNode) => void, node);
    else if (desc.get) (dynamic ??= []).push(key);
    else setProp(node, key, desc.value);
  }
  if (!dynamic) return;
  const keys = dynamic;
  effect(
    () => keys.map((key) => props[key]),
    (values: unknown[], prev?: unknown[]) => {
      for (let i = 0; i < keys.length; i++) {
        if (values[i] !== prev?.[i]) setProp(node, keys[i]!, values[i], prev?.[i]);
      }
    },
  );
}

export { nativeComponent, type NativeComponentConfig } from "./native-component";
export { List, type ListHandle, type ListProps } from "./list";
export { Pressable, type PressableProps, type PressableState } from "./pressable";
export { TextInput, type TextInputChangeEvent, type TextInputHandle, type TextInputProps } from "./text-input";
export { Pressability, type PressabilityConfig, type Rect, type RectOrSize } from "./pressability";

// The dev error overlay (docs/dx.md), drawn over every surface in debug builds.
import { setDevOverlay } from "@solid-native/renderer";
import { DevOverlay } from "./dev-overlay";
declare const __DEV__: boolean | undefined;
if (typeof __DEV__ !== "undefined" && __DEV__) setDevOverlay(DevOverlay);
export { DevOverlay } from "./dev-overlay";
