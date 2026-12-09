import type { TextLayoutEvent } from "./events";
import { attachVirtualGesture } from "@vipierozan99/solid-native-gestures";
import { devWarn, createComponent, createElement, type GestureResponderEvent, type JSX } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { applyProps, type ViewProps } from "./index";
import type { StyleProp, TextStyle } from "./style";
import { createPress, PressScopeContext } from "./press";

export interface TextProps extends ViewProps {
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  /** A press on the text, or on this span of it (a nested `<Text>`). */
  onPress?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  /** The text's lines once laid out (`nativeEvent.lines`), as RN's. */
  onTextLayout?: (event: TextLayoutEvent) => void;
  /** Ignores presses. */
  disabled?: boolean;
}

const PRESS_KEYS = new Set(["onPress", "onLongPress", "onPressIn", "onPressOut", "disabled"]);


/**
 * Nested `<Text>` must be `RCTVirtualText` (a span inside the outer paragraph), like RN's
 * `TextAncestorContext`. The host tree decides that when the node is inserted under a text
 * container (`insertNode` in @vipierozan99/solid-native-renderer). Raw strings are only legal under either.
 *
 * Presses are gestures (docs/gestures.md): a pressable text's tap, outer text or span, attaches
 * to its node as a virtual child of the window's gesture host (`attachVirtualGesture`). RNGH
 * hit-tests spans natively. A text that doesn't press is its node and nothing else: text is
 * most of a screen's nodes.
 */
export function Text(props: TextProps): JSX.Element {
  const node = createElement("RCTText");
  if (!("onPress" in props || "onLongPress" in props || "onPressIn" in props || "onPressOut" in props)) {
    applyProps(node, props);
    return node as unknown as JSX.Element;
  }
  const press = createPress(() => node, {
    get disabled() {
      return props.disabled;
    },
    get onPress() {
      return props.onPress;
    },
    get onLongPress() {
      return props.onLongPress;
    },
    get onPressIn() {
      return props.onPressIn;
    },
    get onPressOut() {
      return props.onPressOut;
    },
  });
  applyProps(
    node,
    forward(props, PRESS_KEYS, {
      get children() {
        // Spans inside press instead of this text (as RN's responder picks the innermost).
        return createComponent(PressScopeContext as never, {
          value: press.scope,
          get children() {
            return props.children;
          },
        });
      },
    }) as ViewProps,
  );
  if (!attachVirtualGesture(node.tag, press.gesture)) {
    devWarn("SN_NO_GESTURE_ROOT", "A <Text onPress> rendered outside a gesture root view (@vipierozan99/solid-native-gestures): it won't press.");
  }
  return node as unknown as JSX.Element;
}
