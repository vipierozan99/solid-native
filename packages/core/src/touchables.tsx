import { createSignal, omit, onCleanup, untrack } from "solid-js";
import { attachVirtualGesture, GestureDetector } from "@solid-native/gestures";
import { effect, flattenStyle, setProp, setTransitionStyle, type GestureResponderEvent, type HostNode, type JSX, type NativeSyntheticEvent } from "@solid-native/renderer";
import type { AccessibilityProps } from "./accessibility-props";
import type { Style } from "./index";
import { createPress, PressScopeContext, type RectOrSize } from "./press";
import { Pressable } from "./pressable";
import { Text } from "./text";
import { View } from "./index";

/**
 * RN's Touchables and `Button`, for code ported from React: the same props and look, on
 * `Pressable`'s presses (gestures, docs/gestures.md). New code can use `Pressable` with a style
 * function. No `TouchableNativeFeedback` (its ripple is `android_ripple`'s, which isn't here yet).
 */

export interface TouchableWithoutFeedbackProps extends AccessibilityProps {
  children?: JSX.Element;
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  /** Ms from press in to `onLongPress`. Defaults to 500. */
  delayLongPress?: number;
  /** Ms from touch start to `onPressIn`. */
  delayPressIn?: number;
  disabled?: boolean;
  hitSlop?: RectOrSize;
  pressRetentionOffset?: RectOrSize;
  /** No click sound on press. */
  touchSoundDisabled?: boolean;
  focusable?: boolean;
  onFocus?: (event: NativeSyntheticEvent) => void;
  onBlur?: (event: NativeSyntheticEvent) => void;
  onLayout?: (event: NativeSyntheticEvent) => void;
  testID?: string;
}

export interface TouchableOpacityProps extends TouchableWithoutFeedbackProps {
  style?: Style;
  /** The opacity while pressed. Defaults to 0.2. */
  activeOpacity?: number;
  [prop: string]: unknown;
}

export interface TouchableHighlightProps extends TouchableWithoutFeedbackProps {
  style?: Style;
  /** The child's opacity while pressed. Defaults to 0.85. */
  activeOpacity?: number;
  /** The color showing through while pressed. Defaults to black. */
  underlayColor?: string;
  onShowUnderlay?: () => void;
  onHideUnderlay?: () => void;
  [prop: string]: unknown;
}

/** Pressable's props from a Touchable's. */
function pressableProps(props: TouchableWithoutFeedbackProps) {
  return {
    get unstable_pressDelay() { return props.delayPressIn; },
    get android_disableSound() { return props.touchSoundDisabled; },
  };
}

const TOUCHABLE_OWN = ["activeOpacity", "underlayColor", "onShowUnderlay", "onHideUnderlay", "delayPressIn", "touchSoundDisabled", "style", "children", "onPressIn", "onPressOut"] as const;

const frame: (cb: (time: number) => void) => unknown =
  (globalThis as { requestAnimationFrame?: (cb: (time: number) => void) => unknown }).requestAnimationFrame ??
  ((cb) => setTimeout(() => cb(performance.now()), 16));

/** Easing.inOut(Easing.quad), as RN's TouchableOpacity. */
const inOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

/**
 * RN's `TouchableOpacity`: its view dims to `activeOpacity` at once on press in, and fades back
 * in 250 ms on press out, as RN's. The fade runs in JS (a commit a frame), where RN's runs on
 * its native driver: for presses where that matters, `Pressable` with a UI value from
 * @solid-native/animated.
 */
export function TouchableOpacity(props: TouchableOpacityProps): JSX.Element {
  const rest = omit(props, ...TOUCHABLE_OWN);
  const inactive = () => {
    const opacity = flattenStyle(props.style).opacity;
    return typeof opacity === "number" ? opacity : 1;
  };
  const [opacity, setOpacity] = createSignal<number | null>(null);
  let run = 0;
  onCleanup(() => run++);
  const fadeTo = (to: number, duration: number) => {
    const id = ++run;
    const from = opacity() ?? inactive();
    if (duration === 0) return setOpacity(to);
    const start = performance.now();
    const step = (now: number) => {
      if (id !== run) return;
      const t = Math.min(1, (now - start) / duration);
      setOpacity(from + (to - from) * inOutQuad(t));
      if (t < 1) frame(step);
      else setOpacity(null);
    };
    frame(step);
  };
  return (
    <Pressable
      {...rest}
      {...pressableProps(props)}
      style={[props.style, opacity() === null ? null : { opacity: opacity() }] as Style}
      onPressIn={(event: GestureResponderEvent) => {
        fadeTo(props.activeOpacity ?? 0.2, 0);
        props.onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        fadeTo(inactive(), 250);
        props.onPressOut?.(event);
      }}
    >
      {props.children}
    </Pressable>
  );
}

/**
 * RN's `TouchableHighlight`: while pressed, its view's background is `underlayColor` and its one
 * child is at `activeOpacity`, so the color shows through it.
 */
export function TouchableHighlight(props: TouchableHighlightProps): JSX.Element {
  const rest = omit(props, ...TOUCHABLE_OWN);
  const [shown, setShown] = createSignal(false);
  let child: HostNode | undefined;
  const show = (on: boolean) => {
    setShown(on);
    if (child) setTransitionStyle(child, on ? { opacity: props.activeOpacity ?? 0.85 } : null);
    if (on) props.onShowUnderlay?.();
    else props.onHideUnderlay?.();
  };
  return (
    <Pressable
      {...rest}
      {...pressableProps(props)}
      style={[props.style, shown() ? { backgroundColor: props.underlayColor ?? "black" } : null] as Style}
      onPressIn={(event: GestureResponderEvent) => {
        show(true);
        props.onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        show(false);
        props.onPressOut?.(event);
      }}
    >
      {(() => {
        child = untrack(() => resolveHost(props.children));
        if (!child) throw new Error("TouchableHighlight must have exactly one child, a native component (a View).");
        return child as unknown as JSX.Element;
      })()}
    </Pressable>
  );
}

/** Props TouchableWithoutFeedback hands to its child, as RN's does. */
const CHILD_PROPS = [
  "testID",
  "nativeID",
  "onLayout",
  "hitSlop",
  "onFocus",
  "onBlur",
  "accessible",
  "accessibilityLabel",
  "accessibilityHint",
  "accessibilityRole",
  "accessibilityState",
  "accessibilityValue",
  "accessibilityActions",
  "onAccessibilityAction",
  "accessibilityLiveRegion",
  "importantForAccessibility",
  "accessibilityElementsHidden",
  "accessibilityLabelledBy",
  "role",
  "id",
  "tabIndex",
  "aria-label",
  "aria-labelledby",
  "aria-live",
  "aria-hidden",
  "aria-busy",
  "aria-checked",
  "aria-disabled",
  "aria-expanded",
  "aria-selected",
  "aria-valuemax",
  "aria-valuemin",
  "aria-valuenow",
  "aria-valuetext",
] as const;

/**
 * RN's `TouchableWithoutFeedback`: presses on its one child, a native component, with no view of
 * its own. Its accessibility props, `testID`, `nativeID`, `onLayout` and `hitSlop` go to the child.
 */
export function TouchableWithoutFeedback(props: TouchableWithoutFeedbackProps): JSX.Element {
  let child: HostNode | undefined;
  const { gesture, scope } = createPress(() => child, {
    get disabled() { return props.disabled; },
    get hitSlop() { return props.hitSlop; },
    get pressRectOffset() { return props.pressRetentionOffset; },
    get android_disableSound() { return props.touchSoundDisabled; },
    get delayLongPress() { return props.delayLongPress; },
    get delayPressIn() { return props.delayPressIn; },
    get onLongPress() { return props.onLongPress; },
    get onPress() { return props.onPress; },
    get onPressIn() { return props.onPressIn; },
    get onPressOut() { return props.onPressOut; },
  });
  child = untrack(() => resolveHost(<PressScopeContext value={scope}>{props.children}</PressScopeContext>));
  if (!child) throw new Error("TouchableWithoutFeedback must have exactly one child, a native component (a View).");
  const node = child;
  for (const name of CHILD_PROPS) {
    effect(
      () => props[name],
      (value: unknown, prev: unknown) => {
        if (value !== undefined || prev !== undefined) setProp(node, name, value, prev);
      },
    );
  }
  effect(
    () => [props.focusable !== false, props.accessible !== false] as const,
    ([focusable, accessible]: readonly [boolean, boolean]) => {
      setProp(node, "focusable", focusable);
      setProp(node, "accessible", accessible);
    },
  );
  // As Pressable: native kept (the tap is attached to it), and a click that isn't a touch presses.
  setProp(node, "collapsable", false);
  setProp(node, "onClick", (event: NativeSyntheticEvent) => {
    if (Object.prototype.hasOwnProperty.call(event?.nativeEvent ?? {}, "pointerType")) return;
    if (event?.currentTarget !== event?.target) return event?.stopPropagation();
    if (props.onPress != null && props.disabled !== true) props.onPress(event as unknown as GestureResponderEvent);
  });
  if (attachVirtualGesture(node.tag, gesture)) return node as unknown as JSX.Element;
  return <GestureDetector gesture={gesture}>{node as unknown as JSX.Element}</GestureDetector>;
}

export interface ButtonProps extends AccessibilityProps {
  title: string;
  onPress?: (event: GestureResponderEvent) => void;
  /** The background color on Android (the text color on iOS). Defaults to #2196F3. */
  color?: string;
  disabled?: boolean;
  testID?: string;
  touchSoundDisabled?: boolean;
  focusable?: boolean;
}

/**
 * RN's `Button` as it looks on Android: an uppercase title on a raised blue rectangle, gray
 * when disabled. RN's ripples; this one dims while pressed (TouchableOpacity's feedback).
 */
export function Button(props: ButtonProps): JSX.Element {
  const rest = omit(props, "title", "onPress", "color", "disabled", "testID", "touchSoundDisabled");
  return (
    <TouchableOpacity
      {...rest}
      role={props.role ?? "button"}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ ...props.accessibilityState, disabled: props.disabled ?? props.accessibilityState?.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      touchSoundDisabled={props.touchSoundDisabled}
      activeOpacity={0.6}
    >
      <View
        style={{
          elevation: 4,
          backgroundColor: props.disabled ? "#dfdfdf" : (props.color ?? "#2196F3"),
          borderRadius: 2,
        }}
      >
        <Text
          style={{ textAlign: "center", margin: 8, color: props.disabled ? "#a1a1a1" : "white", fontWeight: "500" }}
        >
          {props.title.toUpperCase()}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

function resolveHost(value: unknown): HostNode | undefined {
  while (typeof value === "function") value = (value as () => unknown)();
  if (Array.isArray(value)) return value.length === 1 ? resolveHost(value[0]) : undefined;
  return value && typeof value === "object" && "tag" in value ? (value as HostNode) : undefined;
}
