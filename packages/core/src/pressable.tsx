import type { AccessibilityProps } from "./accessibility-props";
import { createSignal, getObserver, omit, untrack } from "solid-js";
import { attachVirtualGesture, GestureDetector, type AnyGesture } from "@vipierozan99/solid-native-gestures";
import { devWarn, type GestureResponderEvent, type HostNode, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { View, type Style, type ViewProps } from "./index";
import { createPress, PressScopeContext, type RectOrSize } from "./press";

export interface PressableState {
  readonly pressed: boolean;
}

export interface PressableProps extends AccessibilityProps, Omit<ViewProps, "children" | "style" | "hitSlop" | "focusable" | "onFocus" | "onBlur" | keyof AccessibilityProps> {
  /** A function child is called once with a reactive state: read `state.pressed`, don't destructure. */
  children?: JSX.Element | ((state: PressableState) => JSX.Element);
  style?: Style | ((state: PressableState) => Style);
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  /** Ms from press in to `onLongPress`. Defaults to 500. */
  delayLongPress?: number;
  /** Ms from touch start to press in. */
  unstable_pressDelay?: number;
  disabled?: boolean;
  /** Extends the touchable area beyond the view's bounds. */
  hitSlop?: RectOrSize;
  /** How far a touch can move outside `hitSlop` before the press is cancelled. */
  pressRetentionOffset?: RectOrSize;
  android_disableSound?: boolean;
  /** Gestures the press may be recognized together with (e.g. a pan on a parent). */
  simultaneousWith?: AnyGesture | readonly AnyGesture[];
  /** Gestures that must fail before the press begins. */
  requireToFail?: AnyGesture | readonly AnyGesture[];
  /**
   * Whether the keyboard, a D-pad or a TV remote can focus it (default true, as RN's). Focused,
   * Enter or the D-pad's center presses it (`onPress`, through a click).
   */
  focusable?: boolean;
  /** It got focus (keyboard, D-pad, `focus()`). Not touches: a tap doesn't focus a view. */
  onFocus?: (event: NativeSyntheticEvent) => void;
  /** It lost focus. */
  onBlur?: (event: NativeSyntheticEvent) => void;
  /** Gestures that wait for the press to fail. */
  block?: AnyGesture | readonly AnyGesture[];
  testID?: string;
}

/**
 * RN's `Pressable`, on a gesture (docs/gestures.md): it takes part in the same arbitration as
 * scroll views and your gestures. When a parent scroll view or swipe takes the touch, the press
 * ends without `onPress`. Focus as RN's: `focusable` (default true), `onFocus`, `onBlur`.
 * TODO: android_ripple, hover.
 */
export function Pressable(props: PressableProps): JSX.Element {
  const [pressed, setPressed] = createSignal(false);
  // Dev: while the function child runs; a read of `pressed` then is read once.
  let makingChildren = false;
  const state: PressableState = {
    get pressed() {
      // Read in what the child made (a text's reactive child) is tracked there: that's fine.
      if (dev && makingChildren && !getObserver()) warnPressedReadOnce();
      return pressed();
    },
  };
  let view: HostNode | undefined;

  // Getters so the latest props are read at event time.
  const { gesture, scope } = createPress(() => view, {
    get disabled() { return props.disabled; },
    get hitSlop() { return props.hitSlop; },
    get pressRectOffset() { return props.pressRetentionOffset; },
    get android_disableSound() { return props.android_disableSound; },
    get delayLongPress() { return props.delayLongPress; },
    get delayPressIn() { return props.unstable_pressDelay; },
    get onLongPress() { return props.onLongPress; },
    get onPress() { return props.onPress; },
    get simultaneousWith() { return props.simultaneousWith; },
    get requireToFail() { return props.requireToFail; },
    get block() { return props.block; },
    checkTarget: true,
    onPressIn: (event) => {
      setPressed(true);
      props.onPressIn?.(event);
    },
    onPressOut: (event) => {
      setPressed(false);
      props.onPressOut?.(event);
    },
  });

  const rest = omit(props, ...OWN_PROPS);
  // Made under the scope's provider, so presses inside see it.
  const children = () => {
    const children = props.children;
    if (typeof children !== "function") return children;
    makingChildren = true;
    try {
      return untrack(() => children(state));
    } finally {
      makingChildren = false;
    }
  };

  const node = (
    <View
      {...rest}
      ref={(node: HostNode) => (view = node)}
      // Kept a native view (Fabric flattens views that only lay out): the tap is attached to it.
      collapsable={false}
      // Focusable views are clickable on Android: Enter or the D-pad's center clicks the
      // focused one, which presses (onClick below). A touch doesn't click: RN's views take
      // touches without Android's click handling.
      focusable={props.focusable !== false}
      accessible={props.accessible !== false}
      // Screen readers announce it disabled, as RN's does: `disabled` wins over aria-disabled.
      aria-disabled={props.disabled ?? props["aria-disabled"]}
      hitSlop={props.hitSlop}
      onClick={(event: NativeSyntheticEvent) => onAccessibilityClick(event, props)}
      style={typeof props.style === "function" ? props.style(state) : props.style}
    >
      <PressScopeContext value={scope}>{children()}</PressScopeContext>
    </View>
  );
  // The tap goes on the view as a virtual child of the window's gesture host: no detector node
  // per pressable (docs/gestures.md, decision 7). Without a host, a detector of its own.
  if (view && attachVirtualGesture(view.tag, gesture)) return node;
  return <GestureDetector gesture={gesture}>{node}</GestureDetector>;
}

/** A click that isn't a touch presses too: Enter or the D-pad on the focused view, TalkBack's double tap. */
function onAccessibilityClick(event: NativeSyntheticEvent, props: PressableProps): void {
  // Clicks from pointer events would fire onPress a second time.
  if (Object.prototype.hasOwnProperty.call(event?.nativeEvent ?? {}, "pointerType")) return;
  // Only on the real target, not nested pressables.
  if (event?.currentTarget !== event?.target) {
    event?.stopPropagation();
    return;
  }
  if (props.onPress != null && props.disabled !== true) props.onPress(event as unknown as GestureResponderEvent);
}

const OWN_PROPS = [
  "children",
  "style",
  "onPress",
  "onPressIn",
  "onPressOut",
  "onLongPress",
  "delayLongPress",
  "unstable_pressDelay",
  "disabled",
  "hitSlop",
  "pressRetentionOffset",
  "android_disableSound",
  "simultaneousWith",
  "requireToFail",
  "block",
  "focusable",
] as const;

const dev = typeof __DEV__ !== "undefined" && __DEV__;

/** Dev: the function child read `pressed` as it ran (destructured it), not where it's shown. */
function warnPressedReadOnce(): void {
  devWarn(
    "SN_PRESSED_READ_ONCE",
    "Pressable's function child read `pressed` once, as it was made (`({ pressed }) => …` destructures it): it won't change. " +
      "The child is called once with a reactive state: take `state` and read `state.pressed` where it's used, `(state) => <Text>{state.pressed ? \"Pressed\" : \"Press me\"}</Text>`.",
    { key: "Pressable.pressed" },
  );
}
