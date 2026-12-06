import { $PROXY, untrack } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import {
  createElement,
  effect,
  flattenStyle,
  insert,
  ref,
  setProp,
  spread,
  type EnterHandler,
  type ExitHandler,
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
  /** Animates the view in when it's inserted (`FadeIn`, ... from @solid-native/animated; docs/transitions.md). */
  entering?: EnterHandler;
  /** Animates the view out when it's removed; it stays mounted until the animation ends (`FadeOut`, ...). */
  exiting?: ExitHandler;
  /** Animates the view's frame changes (`LinearTransition`, ... from @solid-native/animated). */
  layout?: unknown;
  /** A view mounted while another with the same tag is on screen flies from it (@solid-native/animated). */
  sharedTransitionTag?: string;
  /** The shared transition's timing (`SharedTransition`, a `LinearTransition` variant). */
  sharedTransitionStyle?: unknown;
  /**
   * How children that exit and children that enter share this view (docs/transitions.md):
   * `popLayout` (default) takes an exiting child out of the layout at once; `sync` keeps it in
   * the layout until its exit ends; `wait` also holds new children back until then.
   */
  presenceMode?: "popLayout" | "sync" | "wait";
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
  /** Pull to refresh: a `<RefreshControl refreshing={…} onRefresh={…} />`. */
  refreshControl?: JSX.Element;
}

/**
 * RN's `ScrollView` host structure: a scroll view (`RCTScrollView`, or on Android
 * `AndroidHorizontalScrollView` when horizontal) holding one content view, with RN's base styles.
 * Other props go to the scroll view as they are; `refreshControl` takes a `RefreshControl`. No
 * JS-side features yet (sticky headers, keyboard handling, `scrollTo`).
 */
export function ScrollView(props: ScrollViewProps): JSX.Element {
  const horizontal = !!props.horizontal;
  const android = Platform.OS === "android";
  const scroll = createElement(horizontal && android ? "AndroidHorizontalScrollView" : "RCTScrollView");
  const content = createElement(horizontal && android ? "AndroidHorizontalScrollContentView" : "RCTScrollContentView");
  // Created once: the prop is a getter that would make a new one on every read.
  // In dev a component's output is an accessor (hot reload's boundary): read through it.
  const refresh = untrack(() => {
    let value: unknown = props.refreshControl;
    while (typeof value === "function") value = (value as () => unknown)();
    return value;
  }) as HostNode | undefined;
  const wrapped = !!refresh && android;
  const outer: ViewProps = {};
  for (const key of Object.keys(props)) {
    if (key === "children" || key === "contentContainerStyle" || key === "style" || key === "horizontal" || key === "refreshControl") continue;
    Object.defineProperty(outer, key, Object.getOwnPropertyDescriptor(props, key)!);
  }
  const base = horizontal ? BASE_HORIZONTAL : BASE_VERTICAL;
  Object.defineProperty(outer, "style", {
    enumerable: true,
    // Wrapped in Android's refresh layout, which takes the layout styles (RN's splitLayoutProps).
    get: () => (wrapped ? [base, splitLayout(props.style).inner] : [base, props.style]),
  });
  // A child scroll view handles the drag before the refresh layout around it.
  if (wrapped && !("nestedScrollEnabled" in props)) outer.nestedScrollEnabled = true;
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
  if (refresh && !wrapped) {
    // iOS: the refresh control is the scroll view's first child.
    insert(scroll, refresh);
  }
  insert(scroll, content);
  if (!wrapped) return scroll;
  effect(
    () => [base, splitLayout(props.style).outer],
    (style, prev) => {
      setProp(refresh!, "style", style, prev);
    },
  );
  insert(refresh!, scroll);
  return refresh!;
}

/** The style keys that go on the layout around a scroll view: RN's `splitLayoutProps`. */
const LAYOUT_KEYS = new Set([
  "margin", "marginHorizontal", "marginVertical", "marginBottom", "marginTop", "marginLeft", "marginRight",
  "flex", "flexGrow", "flexShrink", "flexBasis", "alignSelf",
  "height", "minHeight", "maxHeight", "width", "minWidth", "maxWidth",
  "position", "left", "right", "bottom", "top", "transform", "transformOrigin", "rowGap", "columnGap", "gap",
]);

function splitLayout(style: Style): { outer: Record<string, unknown>; inner: Record<string, unknown> } {
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flattenStyle(style))) (LAYOUT_KEYS.has(key) ? outer : inner)[key] = value;
  return { outer, inner };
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
export { ActivityIndicator, type ActivityIndicatorProps } from "./activity-indicator";
export { Image, type ImageProps, type ImageSource, type ImageURISource, type ResizeMode } from "./image";
export { Keyboard, type KeyboardEvent, type KeyboardEventName, type KeyboardMetrics } from "./keyboard";
export { KeyboardAvoidingView, type KeyboardAvoidingViewProps } from "./keyboard-avoiding-view";
export { Modal, type ModalProps } from "./modal";
export { RefreshControl, type RefreshControlProps } from "./refresh-control";
export { SafeAreaView } from "./safe-area-view";
export { StatusBar, type StatusBarAnimation, type StatusBarProps, type StatusBarStyle } from "./status-bar";
export { Switch, type SwitchProps } from "./switch";

// The dev error overlay (docs/dx.md), drawn over every surface in debug builds.
import { setDevOverlay } from "@solid-native/renderer";
import { DevOverlay } from "./dev-overlay";
declare const __DEV__: boolean | undefined;
if (typeof __DEV__ !== "undefined" && __DEV__) setDevOverlay(DevOverlay);
export { DevOverlay } from "./dev-overlay";
