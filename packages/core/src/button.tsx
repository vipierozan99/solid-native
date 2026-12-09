import { omit } from "solid-js";
import type { GestureResponderEvent, JSX } from "@vipierozan99/solid-native-renderer";
import type { AccessibilityProps } from "./accessibility-props";
import { Pressable } from "./pressable";
import { Text } from "./text";
import { View } from "./index";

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
 * when disabled. A `Pressable`; RN's ripples, this one dims while pressed.
 */
export function Button(props: ButtonProps): JSX.Element {
  const rest = omit(props, "title", "onPress", "color", "disabled", "testID", "touchSoundDisabled");
  return (
    <Pressable
      {...rest}
      role={props.role ?? "button"}
      accessibilityState={{ ...props.accessibilityState, disabled: props.disabled ?? props.accessibilityState?.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      android_disableSound={props.touchSoundDisabled}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
    >
      <View
        style={{
          elevation: 4,
          backgroundColor: props.disabled ? "#dfdfdf" : (props.color ?? "#2196F3"),
          borderRadius: 2,
        }}
      >
        {/* Uppercase on screen only: queries and screen readers get the title as written. */}
        <Text style={{ textAlign: "center", margin: 8, color: props.disabled ? "#a1a1a1" : "white", fontWeight: "500", textTransform: "uppercase" }}>
          {props.title}
        </Text>
      </View>
    </Pressable>
  );
}
