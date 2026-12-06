import { flush } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import { createElement, registerViewProps, type HostNode, type JSX, type NativeSyntheticEvent } from "@solid-native/renderer";
import { createNativeGesture, GestureDetector } from "@solid-native/gestures";
import { forward } from "./forward";
import { applyProps, type Style, type ViewProps } from "./index";

export interface SwitchProps extends ViewProps {
  /** On or off. A controlled value: a toggle the app doesn't take flips back. */
  value?: boolean;
  /** Called with the new value when the user toggles it. */
  onValueChange?: (value: boolean) => void;
  /** The raw change event (`nativeEvent.value`). */
  onChange?: (event: NativeSyntheticEvent<{ value: boolean }>) => void;
  disabled?: boolean;
  /** The knob's color. */
  thumbColor?: string;
  /** The track's color, off and on. */
  trackColor?: { false?: string; true?: string };
  /** iOS: the color behind the track when off. */
  ios_backgroundColor?: string;
}

registerViewProps("AndroidSwitch", { colors: ["thumbColor", "thumbTintColor", "trackColorForFalse", "trackColorForTrue", "trackTintColor"] });
registerViewProps("Switch", { colors: ["onTintColor", "thumbTintColor", "tintColor"] });

/**
 * RN's `Switch`: Android's `SwitchCompat` (`AndroidSwitch`) or iOS's `UISwitch`. Controlled
 * like RN's: after a toggle, if `value` doesn't follow, native is set back to it.
 */
export function Switch(props: SwitchProps): JSX.Element {
  const android = Platform.OS === "android";
  const node = createElement(android ? "AndroidSwitch" : "Switch");
  // What native shows after the last toggle, until `value` catches up.
  let nativeValue: boolean | null = null;

  const onChange = (event: NativeSyntheticEvent<{ value: boolean }>) => {
    nativeValue = event.nativeEvent.value;
    props.onChange?.(event);
    props.onValueChange?.(event.nativeEvent.value);
    // Apply the handler's writes, then check whether `value` followed.
    flush();
    reconcile();
  };
  const reconcile = () => {
    const value = props.value === true;
    if (nativeValue !== null && nativeValue !== value) node.dispatchCommand(android ? "setNativeValue" : "setValue", [value]);
    nativeValue = null;
  };

  const platform = android
    ? {
        get enabled() {
          return props.disabled !== true;
        },
        get on() {
          return props.value === true;
        },
        get thumbTintColor() {
          return props.thumbColor;
        },
        get trackColorForFalse() {
          return props.trackColor?.false;
        },
        get trackColorForTrue() {
          return props.trackColor?.true;
        },
        get trackTintColor() {
          return props.value === true ? props.trackColor?.true : props.trackColor?.false;
        },
        get style() {
          return props.style;
        },
      }
    : {
        get disabled() {
          return props.disabled;
        },
        get value() {
          return props.value === true;
        },
        get onTintColor() {
          return props.trackColor?.true;
        },
        get thumbTintColor() {
          return props.thumbColor;
        },
        get tintColor() {
          return props.trackColor?.false;
        },
        get style(): Style {
          return [{ alignSelf: "flex-start" }, props.style, props.ios_backgroundColor ? { backgroundColor: props.ios_backgroundColor, borderRadius: 16 } : null];
        },
      };

  applyProps(
    node,
    forward(
      props,
      OWN,
      // Assigned onto a copy of the getters: a spread would read them once.
      Object.assign(descriptors(platform), {
        accessibilityRole: "switch",
        onChange,
      }),
    ) as ViewProps,
  );
  // A drag on the switch is the switch's: a scroll view doesn't take it over (RNGH's Switch
  // config).
  return GestureDetector({
    gesture: createNativeGesture({ shouldActivateOnStart: true, disallowInterruption: true, shouldCancelWhenOutside: false }),
    children: node as unknown as JSX.Element,
  });
}

/** A copy of `obj` that keeps its getters. */
function descriptors(obj: object): object {
  return Object.defineProperties({}, Object.getOwnPropertyDescriptors(obj));
}

const OWN = new Set(["value", "onValueChange", "onChange", "disabled", "thumbColor", "trackColor", "ios_backgroundColor", "style"]);
