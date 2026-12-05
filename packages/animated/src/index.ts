/**
 * @solid-native/animated: values on the UI thread (architecture §6). See core.ts for the API
 * and docs/animated.md for how it works.
 */
import "./native";

export { createUIMemo, createUIValue, toJS, toUI, type UIMemo, type UIValue } from "./core";
export {
  Easing,
  withDelay,
  withSpring,
  withTiming,
  type AnimationCallback,
  type EasingFunction,
  type SpringConfig,
  type TimingConfig,
  type UIAnimation,
} from "./animations";
export { interpolate, interpolateColor } from "./colors";
export { pan, type PanConfig, type PanEvent, type PanHandlers } from "./gestures";
