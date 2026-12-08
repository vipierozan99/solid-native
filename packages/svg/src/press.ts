import { onCleanup } from "solid-js";
import type { GestureResponderEvent } from "@vipierozan99/solid-native-renderer";
import type { Props } from "./extract";

/** The press props a shape takes, as react-native-svg's (and Pressable's) names. */
export interface PressProps {
  onPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  /** How long a press is held before it's a long press, in ms. Default 500. */
  delayLongPress?: number;
  disabled?: boolean;
}

/** How far a finger may move, in dp, before the press is cancelled. */
const SLOP = 10;

/**
 * Presses on a shape. SVG elements aren't views on their own: native draws them all inside the
 * Svg's view, and finds the shape under a finger only for elements marked `responsible`. React
 * Native then sends that shape the touch events (`topTouchStart`, …), which the renderer
 * delivers as `onTouchStart`, … This turns them into presses, as react-native-svg's responder
 * code does, and as Pressable behaves: press in, then press (or long press) and press out.
 *
 * Returns a function that adds what native needs to a shape's props: `responsible` and the
 * touch handlers, while it has any press handler.
 */
export function createPress(props: PressProps): (out: Props) => void {
  let down: { x: number; y: number } | null = null;
  let long = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  onCleanup(stop);
  const release = (event: GestureResponderEvent, pressed: boolean) => {
    if (!down) return;
    down = null;
    stop();
    props.onPressOut?.(event);
    if (pressed && !(long && props.onLongPress)) props.onPress?.(event);
  };
  const handlers = {
    onTouchStart(event: GestureResponderEvent) {
      const { touches, pageX, pageY } = event.nativeEvent;
      if (props.disabled || touches.length > 1) return;
      down = { x: pageX, y: pageY };
      long = false;
      props.onPressIn?.(event);
      if (props.onLongPress) {
        timer = setTimeout(() => {
          long = true;
          props.onLongPress?.(event);
        }, props.delayLongPress ?? 500);
      }
    },
    onTouchMove(event: GestureResponderEvent) {
      if (!down) return;
      const { pageX, pageY } = event.nativeEvent;
      if (Math.hypot(pageX - down.x, pageY - down.y) > SLOP) release(event, false);
    },
    onTouchEnd: (event: GestureResponderEvent) => release(event, true),
    onTouchCancel: (event: GestureResponderEvent) => release(event, false),
  };
  return (out) => {
    if (!(props.onPress || props.onPressIn || props.onPressOut || props.onLongPress)) return;
    out.responsible = true;
    Object.assign(out, handlers);
  };
}
