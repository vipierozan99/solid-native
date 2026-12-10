import { $PROXY, untrack } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import { createNativeGesture, GestureDetector, InterceptingGestureDetector, type NativeGesture } from "@vipierozan99/solid-native-gestures";
// The UI-thread layer's bridge: worklets' UI runtime and core's native module (docs/architecture.md §6).
// Tests run the layer in-process instead (@vipierozan99/solid-native-testing leaves this out).
import "./ui/native";
import { createKeyboardTaps, KeyboardTapsContext, type KeyboardShouldPersistTaps } from "./keyboard-taps";
import { Keyboard, trackKeyboard } from "./keyboard";
import {
  createComponent,
  createElement,
  devWarn,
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
  type TouchEventPayload,
} from "@vipierozan99/solid-native-renderer";

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

export type { NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import type { LayoutChangeEvent, NativeScrollEvent, ScrollEvent } from "./events";
export type * from "./events";

import type { StyleProp, ViewStyle } from "./style";

/** A view's `style` prop: RN's `ViewStyle`, UI values allowed (style.ts). */
import type { AccessibilityProps } from "./accessibility-props";
export type Style = StyleProp<ViewStyle>;

/**
 * A ref callback. Bivariant, as React's ref types are: a component whose ref is a more specific
 * node (a ScrollView's) still takes a callback written for any node.
 */
export type RefCallback<T> = { bivarianceHack(node: T): void }["bivarianceHack"];

export interface ViewProps extends AccessibilityProps {
  style?: Style;
  testID?: string;
  children?: JSX.Element;
  onLayout?: (event: LayoutChangeEvent) => void;
  onTouchStart?: (event: NativeSyntheticEvent) => void;
  onTouchMove?: (event: NativeSyntheticEvent) => void;
  onTouchEnd?: (event: NativeSyntheticEvent) => void;
  onTouchCancel?: (event: NativeSyntheticEvent) => void;
  /**
   * UI-thread forms of the touch events (worklets, with @vipierozan99/solid-native-animated;
   * docs/animated.md): the payload, RN's `nativeEvent`.
   */
  onTouchStartUI?: (event: TouchEventPayload) => void;
  onTouchMoveUI?: (event: TouchEventPayload) => void;
  onTouchEndUI?: (event: TouchEventPayload) => void;
  onTouchCancelUI?: (event: TouchEventPayload) => void;
  /** `onLayout` on the UI thread: the payload, `{ layout }`. */
  onLayoutUI?: (event: LayoutChangeEvent["nativeEvent"]) => void;
  /** Animates the view in when it's inserted (`FadeIn`, ... from @vipierozan99/solid-native-animated; docs/transitions.md). */
  entering?: EnterHandler;
  /** Animates the view out when it's removed; it stays mounted until the animation ends (`FadeOut`, ...). */
  exiting?: ExitHandler;
  /** Animates the view's frame changes (`LinearTransition`, ... from @vipierozan99/solid-native-animated). */
  layout?: unknown;
  /** A view mounted while another with the same tag is on screen flies from it (@vipierozan99/solid-native-animated). */
  sharedTransitionTag?: string;
  /** The shared transition's timing (`SharedTransition`, a `LinearTransition` variant). */
  sharedTransitionStyle?: unknown;
  /**
   * How children that exit and children that enter share this view (docs/transitions.md):
   * `popLayout` (default) takes an exiting child out of the layout at once; `sync` keeps it in
   * the layout until its exit ends; `wait` also holds new children back until then.
   */
  presenceMode?: "popLayout" | "sync" | "wait";
  /** Whether the view and its children take touches: RN's `auto`, `none`, `box-none`, `box-only`. */
  pointerEvents?: "auto" | "none" | "box-none" | "box-only";
  /** Extends where the view takes touches beyond its bounds (RN's). */
  hitSlop?: { top?: number; left?: number; bottom?: number; right?: number } | number | null;
  /** `false` keeps a view that only lays out (no style that draws) in the native tree, as RN's. */
  collapsable?: boolean;
  collapsableChildren?: boolean;
  removeClippedSubviews?: boolean;
  needsOffscreenAlphaCompositing?: boolean;
  renderToHardwareTextureAndroid?: boolean;
  /** Whether a keyboard or D-pad can focus the view (Android). */
  focusable?: boolean;
  nextFocusDown?: number;
  nextFocusForward?: number;
  nextFocusLeft?: number;
  nextFocusRight?: number;
  nextFocusUp?: number;
  /** The host node: a variable to assign, a callback, or a UI ref (`createUIRef`). */
  ref?: HostNode | RefCallback<HostNode>;
  /**
   * Any native event the view sends (`onScroll`, a library view's `onTabSelected`), and its
   * UI-thread form (`onScrollUI`, with @vipierozan99/solid-native-animated). Other unknown
   * props are type errors: a typo like `testId` doesn't pass silently.
   */
  [handler: `on${string}`]: ((...args: never[]) => unknown) | undefined;
}

export function View(props: ViewProps): JSX.Element {
  const node = createElement("RCTView");
  applyProps(node, props);
  return node;
}

/** What a ScrollView's ref has beyond the host node's: RN's ScrollView methods. */
export interface ScrollViewMethods {
  /** Scrolls to an offset, in dp; animated unless `animated: false`. */
  scrollTo(options?: { x?: number; y?: number; animated?: boolean }): void;
  /** Scrolls to the end: the bottom, or the right when horizontal. */
  scrollToEnd(options?: { animated?: boolean }): void;
  /** Shows the scroll indicators for a moment. */
  flashScrollIndicators(): void;
}

/** A ScrollView's ref: its host node, with `scrollTo`, `scrollToEnd` and `flashScrollIndicators`. */
export type ScrollViewNode = HostNode & ScrollViewMethods;

export interface ScrollViewProps extends ViewProps {
  /** The scroll view's node, with RN's `scrollTo`, `scrollToEnd` and `flashScrollIndicators`; or a UI ref (`createUIRef`). */
  ref?: ScrollViewNode | RefCallback<ScrollViewNode>;
  horizontal?: boolean;
  /**
   * The scroll view's gesture (docs/gestures.md), for your gestures to relate to: a pan
   * `simultaneousWith` it, or that it must `requireToFail`. Make it with
   * `createScrollGesture()`. Default: one of its own.
   */
  gesture?: NativeGesture;
  /** Style of the content view, which holds the children. */
  contentContainerStyle?: Style;
  onScroll?: (event: ScrollEvent) => void;
  /** Pull to refresh: a `<RefreshControl refreshing={…} onRefresh={…} />`. */
  refreshControl?: JSX.Element;
  /**
   * A tap inside while the keyboard is up: `never` (default) only hides the keyboard, `handled`
   * hides it unless a press inside took the tap, `always` leaves it up. As RN's.
   */
  keyboardShouldPersistTaps?: KeyboardShouldPersistTaps;
  /**
   * `on-drag` hides the keyboard when a drag starts scrolling; `interactive` (iOS) lets the drag
   * pull it down. Default `none`. As RN's.
   */
  keyboardDismissMode?: "none" | "on-drag" | "interactive";
  onScrollBeginDrag?: (event: ScrollEvent) => void;
  onScrollEndDrag?: (event: ScrollEvent) => void;
  onMomentumScrollBegin?: (event: ScrollEvent) => void;
  onMomentumScrollEnd?: (event: ScrollEvent) => void;
  /**
   * UI-thread forms of the scroll events (worklets, with @vipierozan99/solid-native-animated;
   * docs/animated.md): the payload, RN's `nativeEvent` (`contentOffset`, ...).
   */
  onScrollUI?: (event: NativeScrollEvent) => void;
  onScrollBeginDragUI?: (event: NativeScrollEvent) => void;
  onScrollEndDragUI?: (event: NativeScrollEvent) => void;
  onMomentumScrollBeginUI?: (event: NativeScrollEvent) => void;
  onMomentumScrollEndUI?: (event: NativeScrollEvent) => void;
  // RN's ScrollView props, passed to native as they are.
  scrollEnabled?: boolean;
  showsVerticalScrollIndicator?: boolean;
  showsHorizontalScrollIndicator?: boolean;
  nestedScrollEnabled?: boolean;
  pagingEnabled?: boolean;
  decelerationRate?: "fast" | "normal" | number;
  scrollEventThrottle?: number;
  snapToInterval?: number;
  snapToOffsets?: readonly number[];
  snapToAlignment?: "start" | "center" | "end";
  snapToStart?: boolean;
  snapToEnd?: boolean;
  disableIntervalMomentum?: boolean;
  contentOffset?: { x: number; y: number };
  overScrollMode?: "auto" | "always" | "never";
  persistentScrollbar?: boolean;
  fadingEdgeLength?: number;
  endFillColor?: string;
  scrollPerfTag?: string;
  bounces?: boolean;
}

const TOUCH_HANDLERS = ["onTouchStart", "onTouchMove", "onTouchEnd", "onTouchCancel"] as const;
const SCROLL_OWN = new Set(["children", "contentContainerStyle", "style", "horizontal", "refreshControl", "gesture", "keyboardShouldPersistTaps", "onScrollBeginDrag", ...TOUCH_HANDLERS]);

/**
 * RN's `ScrollView` host structure: a scroll view (`RCTScrollView`, or on Android
 * `AndroidHorizontalScrollView` when horizontal) holding one content view, with RN's base styles.
 * Other props go to the scroll view as they are; `refreshControl` takes a `RefreshControl`. Its
 * ref has RN's `scrollTo`, `scrollToEnd` and `flashScrollIndicators`.
 */
/** RN's invariant, as a warning: these lay out the content view, which holds the children. */
function checkScrollStyle(style: unknown): void {
  const flat = flattenStyle(style);
  const keys = ["alignItems", "justifyContent"].filter((key) => flat[key] !== undefined);
  if (keys.length === 0) return;
  devWarn(
    "SN_SCROLL_VIEW_CHILD_LAYOUT",
    `ScrollView's style has ${keys.join(" and ")}, which lays out its content view, not your children: put ${keys.length > 1 ? "them" : "it"} in contentContainerStyle.`,
  );
}

export function ScrollView(props: ScrollViewProps): JSX.Element {
  // Read once: it picks the native view (Android's horizontal scroll view is another class).
  const horizontal = untrack(() => !!props.horizontal);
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
  const outer: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (SCROLL_OWN.has(key)) continue;
    Object.defineProperty(outer, key, Object.getOwnPropertyDescriptor(props, key)!);
  }
  // Taps while the keyboard is up, from the touch events, then the app's own handlers.
  const keyboard = createKeyboardTaps(() => props.keyboardShouldPersistTaps);
  for (const key of TOUCH_HANDLERS) {
    outer[key] = (event: NativeSyntheticEvent) => {
      keyboard.handlers[key](event);
      props[key]?.(event);
    };
  }
  // iOS's scroll view does `keyboardDismissMode` natively; on Android RN does `on-drag` in JS.
  outer.onScrollBeginDrag = (event: NativeSyntheticEvent) => {
    if (android && props.keyboardDismissMode === "on-drag") Keyboard.dismiss();
    props.onScrollBeginDrag?.(event as ScrollEvent);
  };
  const base = horizontal ? BASE_HORIZONTAL : BASE_VERTICAL;
  Object.defineProperty(outer, "style", {
    enumerable: true,
    // Wrapped in Android's refresh layout, which takes the layout styles (RN's splitLayoutProps).
    get: () => {
      if (dev) checkScrollStyle(props.style);
      return wrapped ? [base, splitLayout(props.style).inner] : [base, props.style];
    },
  });
  // Android's scroll view sends the momentum events only when asked (RN's ScrollView asks when
  // one of them has a handler).
  if (!("sendMomentumEvents" in props)) {
    Object.defineProperty(outer, "sendMomentumEvents", {
      enumerable: true,
      get: () => !!(props.onMomentumScrollBegin || props.onMomentumScrollEnd || props.onMomentumScrollBeginUI || props.onMomentumScrollEndUI),
    });
  }
  // A child scroll view handles the drag before the refresh layout around it.
  if (wrapped && !("nestedScrollEnabled" in props)) outer.nestedScrollEnabled = true;
  if (horizontal) outer.horizontal = true;
  const methods: ScrollViewMethods = {
    scrollTo: ({ x = 0, y = 0, animated = true } = {}) => scroll.dispatchCommand("scrollTo", [x, y, animated]),
    scrollToEnd: ({ animated = true } = {}) => scroll.dispatchCommand("scrollToEnd", [animated]),
    flashScrollIndicators: () => scroll.dispatchCommand("flashScrollIndicators", []),
  };
  Object.assign(scroll, methods);
  applyProps(scroll, outer);
  applyProps(content, {
    collapsable: false,
    get style() {
      return [horizontal ? CONTENT_HORIZONTAL : null, props.contentContainerStyle];
    },
    get children() {
      return createComponent(KeyboardTapsContext as never, {
        value: keyboard.taps,
        get children() {
          return props.children;
        },
      });
    },
  });
  if (refresh && !wrapped) {
    // iOS: the refresh control is the scroll view's first child.
    insert(scroll, refresh);
  }
  insert(scroll, content);
  if (wrapped) {
    effect(
      () => [base, splitLayout(props.style).outer],
      (style, prev) => {
        setProp(refresh!, "style", style, prev);
      },
    );
    insert(refresh!, scroll);
  }
  // The scroll view is a gesture: presses and pans inside arbitrate with its scrolling natively.
  // RNGH attaches it to the scroll view even when the refresh layout is the detector's child.
  const gesture = untrack(() => props.gesture) ?? createScrollGesture();
  if (!wrapped) return GestureDetector({ gesture, children: scroll as unknown as JSX.Element });
  // The refresh layout's pull is a gesture too, which the scroll waits on: RNGH fails it as soon
  // as the list scrolls instead (its SwipeRefreshLayout hook). As RNGH's own RefreshControl.
  const pull = createNativeGesture({ disallowInterruption: true, shouldCancelWhenOutside: false, block: gesture });
  return InterceptingGestureDetector({
    gesture,
    virtualChildren: [{ viewTag: refresh!.tag, gesture: pull }],
    children: refresh as unknown as JSX.Element,
  });
}

/**
 * A scroll view's gesture (a Native gesture, as RNGH's own `ScrollView` configures it): once it
 * scrolls, nothing interrupts it, and a drag that leaves it keeps scrolling. Without
 * `disallowInterruption`, a drag that starts on a press inside the list would scroll only once
 * the press failed (docs/gestures.md, "Built-ins on top").
 */
export function createScrollGesture(config: Parameters<typeof createNativeGesture>[0] = {}): NativeGesture {
  return createNativeGesture({ disallowInterruption: true, shouldCancelWhenOutside: false, ...config });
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

const BASE_VERTICAL = { flexGrow: 1, flexShrink: 1, flexDirection: "column", overflow: "scroll" } as const;
const BASE_HORIZONTAL = { flexGrow: 1, flexShrink: 1, flexDirection: "row", overflow: "scroll" } as const;
const CONTENT_HORIZONTAL = { flexDirection: "row" } as const;

/**
 * Like the renderer's `spread`, but cheaper for the props compiled JSX passes: a plain object
 * whose static props are data properties and whose dynamic props are getters. Static props are
 * set once, with no reactive node; dynamic ones share one effect; children get one `insert`
 * only if they are dynamic. A `spread` sets up an effect even when nothing can change, which
 * was most of the cost of creating a list row (docs/benchmark.md). Merged or proxied props
 * (`<View {...rest} />`) can gain keys later, so they still go through `spread`.
 */
export function applyProps(node: HostNode, viewProps: object): void {
  const props = viewProps as Record<string, unknown>;
  // The renderer's effects are named by what they write (`RCTView.style`), as Solid's DOM output
  // names its own: a diagnostic raised inside one says which prop (docs/diagnostics.md).
  if ($PROXY in props) {
    spread(node, props, false, dev ? { name: `${node.viewName}.spread` } : undefined);
    return;
  }
  let dynamic: string[] | undefined;
  for (const key of Object.keys(props)) {
    const desc = Object.getOwnPropertyDescriptor(props, key)!;
    if (key === "children") insert(node, desc.get ? () => props.children : desc.value, undefined, undefined, dev ? { name: `${node.viewName}.children` } : undefined);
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
    dev ? { name: keys.map((key) => `${node.viewName}.${key}`).join(", ") } : undefined,
  );
}

export {
  DynamicColorIOS,
  PlatformColor,
  StyleSheet,
  type ColorValue,
  type FlatStyle,
  type ImageStyle,
  type NamedStyles,
  type StyleProp,
  type TextStyle,
  type TransformEntries,
  type UIValued,
  type ViewStyle,
  type WithUIValues,
} from "./style";
export {
  Alert,
  Appearance,
  AppState,
  BackHandler,
  Dimensions,
  I18nManager,
  Linking,
  PermissionsAndroid,
  PixelRatio,
  Platform,
  Share,
  ToastAndroid,
  Vibration,
} from "./apis";
export { Clipboard } from "./clipboard";
export {
  AccessibilityInfo,
  reduceMotionEnabled,
  screenReaderEnabled,
  type AccessibilityChangeEventName,
  type AccessibilityEventType,
} from "./accessibility-info";
export {
  colorScheme,
  fontScale,
  screenDimensions,
  useColorScheme,
  useWindowDimensions,
  windowDimensions,
  type ColorSchemeName,
  type DisplayMetrics,
} from "./environment";
export { nativeComponent, type NativeComponentConfig } from "./native-component";
export { List, type ListHandle, type ListProps, type ScrollToIndexParams, type ViewabilityConfig, type ViewToken } from "./list";
export { SectionList, type Section, type SectionListHandle, type SectionListProps } from "./section-list";
export type { AccessibilityProps, AccessibilityState, AccessibilityValue, Role } from "./accessibility-props";
export { Pressable, type PressableProps, type PressableState } from "./pressable";
export { Button, type ButtonProps } from "./button";
export { Text, type TextProps } from "./text";
export {
  TextInput,
  type TextChangeInfo,
  type TextInputChangeEventData,
  type TextInputHandle,
  type TextInputRef,
  type TextInputProps,
  type WriteResult,
} from "./text-input";
export {
  carryCursor,
  chain,
  filter,
  mask,
  maxLength,
  upperCase,
  type ChangeInfo,
  type ChangeSource,
  type Edit,
  type ControlResult,
  type MaskControl,
  type Selection as TextInputSelection,
  type TextControl,
  type TextState,
} from "./text-control";
export { createPress, PressScopeContext, type Press, type PressConfig, type PressScope, type Rect, type RectOrSize } from "./press";
export { ActivityIndicator, type ActivityIndicatorProps } from "./activity-indicator";
export { Image, type ImageProps, type ImageSource, type ImageStatics, type ImageURISource, type ResizeMode, type SizeCallback } from "./image";
export { ImageBackground, type ImageBackgroundProps } from "./image-background";
export { Keyboard, type KeyboardEvent, type KeyboardEventName, type KeyboardMetrics } from "./keyboard";
export type { KeyboardShouldPersistTaps } from "./keyboard-taps";
export { KeyboardAvoidingContext, KeyboardAvoidingView, type KeyboardAvoidingViewProps } from "./keyboard-avoiding-view";
export { Modal, type ModalProps } from "./modal";
export { RefreshControl, type RefreshControlProps } from "./refresh-control";
export {
  initialWindowMetrics,
  safeAreaFrame,
  safeAreaInsets,
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaFrame,
  useSafeAreaInsets,
  type Edge,
  type EdgeInsets,
  type EdgeMode,
  type Metrics,
  type Rect as SafeAreaFrame,
  type SafeAreaProviderProps,
  type SafeAreaViewProps,
} from "./safe-area";
export { StatusBar, type StatusBarAnimation, type StatusBarProps, type StatusBarStyle } from "./status-bar";
export { Switch, type SwitchProps } from "./switch";
export {
  SharedTransitionBoundary,
  SharedTransitionScopeContext,
  type SharedTransitionGroup,
  type SharedTransitionScope,
} from "./shared-transition-scope";

// Known from the start, for ScrollView's keyboard taps: a call, as a re-export alone wouldn't
// load the module under Metro's inline requires.
trackKeyboard();

// The dev error overlay (docs/dx.md), drawn over every surface in debug builds.
import { setDevOverlay } from "@vipierozan99/solid-native-renderer";
import { DevOverlay } from "./dev-overlay";

if (dev) setDevOverlay(DevOverlay);
export { DevOverlay } from "./dev-overlay";
