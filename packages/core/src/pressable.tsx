import { createMemo, createSignal, omit, onCleanup, untrack } from "solid-js";
import type { GestureResponderEvent, JSX } from "@solid-native/renderer";
import { View, type Style } from "./index";
import { Pressability, type RectOrSize } from "./pressability";

export interface PressableState {
  readonly pressed: boolean;
}

export interface PressableProps {
  /** A function child is called once with a reactive state: read `state.pressed`, don't destructure. */
  children?: JSX.Element | ((state: PressableState) => JSX.Element);
  style?: Style | ((state: PressableState) => Style);
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  /** Ms from press in to `onLongPress`. Defaults to 500. */
  delayLongPress?: number;
  /** Ms from touch start to press in, so a scroll can claim the touch first. */
  unstable_pressDelay?: number;
  disabled?: boolean;
  /** Extends the touchable area beyond the view's bounds. */
  hitSlop?: RectOrSize;
  /** How far a touch can move outside `hitSlop` before the press is cancelled. */
  pressRetentionOffset?: RectOrSize;
  android_disableSound?: boolean;
  /** Whether a parent (e.g. a scroll view) can take over the touch. Defaults to true. */
  cancelable?: boolean;
  testID?: string;
  [prop: string]: unknown;
}

/** RN's `Pressable` on top of the ported `Pressability`. TODO: android_ripple, hover, focus props. */
export function Pressable(props: PressableProps): JSX.Element {
  const [pressed, setPressed] = createSignal(false);
  const state: PressableState = {
    get pressed() {
      return pressed();
    },
  };

  // Getters so the latest props are read at event time, like RN's per-render `configure`.
  const pressability = new Pressability({
    get cancelable() { return props.cancelable; },
    get disabled() { return props.disabled; },
    get hitSlop() { return props.hitSlop; },
    get pressRectOffset() { return props.pressRetentionOffset; },
    get android_disableSound() { return props.android_disableSound; },
    get delayLongPress() { return props.delayLongPress; },
    get delayPressIn() { return props.unstable_pressDelay; },
    get onLongPress() { return props.onLongPress; },
    get onPress() { return props.onPress; },
    onPressIn: (event) => {
      setPressed(true);
      props.onPressIn?.(event);
    },
    onPressOut: (event) => {
      setPressed(false);
      props.onPressOut?.(event);
    },
  });
  onCleanup(() => pressability.reset());

  const rest = omit(props, ...OWN_PROPS);
  const children = createMemo(() => {
    const children = props.children;
    return typeof children === "function" ? untrack(() => children(state)) : children;
  });

  return (
    <View
      {...rest}
      {...pressability.getEventHandlers()}
      accessible={props.accessible !== false}
      hitSlop={props.hitSlop}
      style={typeof props.style === "function" ? props.style(state) : props.style}
    >
      {children()}
    </View>
  );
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
  "pressRetentionOffset",
  "android_disableSound",
  "cancelable",
] as const;
