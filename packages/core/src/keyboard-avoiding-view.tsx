import { createContext, createSignal, onCleanup, useContext } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import { createElement, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { Keyboard } from "./keyboard";
import { applyProps, View, type Style, type ViewProps } from "./index";

export interface KeyboardAvoidingViewProps extends ViewProps {
  /**
   * How it gets out of the keyboard's way: `padding` pads its bottom (the usual choice),
   * `height` shrinks it, `position` moves its content up (in a view styled by
   * `contentContainerStyle`). Without one, it does nothing, as in RN.
   */
  behavior?: "padding" | "height" | "position";
  /** Space between the view's bottom and the screen's, such as a tab bar or a header above it. */
  keyboardVerticalOffset?: number;
  /** Default true. */
  enabled?: boolean;
  /** With `position`: the style of the view that moves. */
  contentContainerStyle?: Style;
}

/**
 * An implementation that follows the keyboard frame by frame, provided by
 * @vipierozan99/solid-native-animated's `KeyboardProvider`. Core can't make UI values itself: animated owns
 * the UI thread.
 */
export const KeyboardAvoidingContext = createContext<((props: KeyboardAvoidingViewProps) => JSX.Element) | null>(null);

/**
 * RN's `KeyboardAvoidingView`: when the soft keyboard covers part of it, it pads, shrinks or
 * moves by that much. Below @vipierozan99/solid-native-animated's `KeyboardProvider`, it moves with the
 * keyboard on every frame of its animation; otherwise it jumps once the keyboard has moved. It measures itself in the window, so it works wherever it is, not only
 * at the top of the screen (RN compares its parent-relative position to the keyboard's).
 */
export function KeyboardAvoidingView(props: KeyboardAvoidingViewProps): JSX.Element {
  const animated = useContext(KeyboardAvoidingContext);
  if (animated) return animated(props);
  const node = createElement("RCTView");
  // Its frame in the window while the keyboard is down: with `height`, the full height.
  let frame: { y: number; height: number } | null = null;
  let keyboardY: number | null = Keyboard.isVisible() ? (Keyboard.metrics()?.screenY ?? null) : null;
  const [bottom, setBottom] = createSignal(0);

  const update = () => {
    if (keyboardY == null || !frame) return setBottom(0);
    const top = keyboardY - (props.keyboardVerticalOffset ?? 0);
    setBottom(Math.max(frame.y + frame.height - top, 0));
  };
  const remeasure = () => {
    node.measure((_x, _y, _width, height, _pageX, pageY) => {
      // Shrunk by `height`: keep the frame it had before the keyboard.
      if (props.behavior === "height" && bottom() > 0 && frame) frame = { y: pageY, height: frame.height };
      else frame = { y: pageY, height };
      update();
    });
  };

  const ios = Platform.OS === "ios";
  const subscriptions = [
    Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (event) => {
      keyboardY = event.endCoordinates.screenY;
      remeasure();
    }),
    Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => {
      keyboardY = null;
      update();
    }),
  ];
  onCleanup(() => subscriptions.forEach((subscription) => subscription.remove()));

  const shift = () => (props.enabled === false ? 0 : bottom());
  const position = () => props.behavior === "position";

  applyProps(
    node,
    forward(props, OWN, {
      get style(): Style {
        const by = shift();
        if (props.behavior === "padding") return [props.style, { paddingBottom: by }];
        if (props.behavior === "height" && by > 0 && frame) return [props.style, { height: frame.height - by, flex: 0 }];
        return props.style;
      },
      onLayout: (event: NativeSyntheticEvent) => {
        remeasure();
        (props.onLayout as ((event: NativeSyntheticEvent) => void) | undefined)?.(event);
      },
      get children() {
        if (!position()) return props.children;
        return View({
          get style(): Style {
            return [props.contentContainerStyle, { bottom: shift() }];
          },
          get children() {
            return props.children;
          },
        });
      },
    }) as ViewProps,
  );
  return node;
}

const OWN = new Set(["behavior", "keyboardVerticalOffset", "enabled", "contentContainerStyle", "style", "onLayout", "children"]);
