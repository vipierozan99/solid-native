/**
 * @vipierozan99/solid-native-animated: values on the UI thread (architecture §6). See core.ts for the API
 * and docs/animated.md for how it works.
 */
import "./native";

export {
  createScrollOffset,
  createUIEffect,
  createUIMemo,
  createUIRef,
  createUIValue,
  readOnUI,
  runOnUISync,
  toJS,
  toUI,
  type UIMemo,
  type UIRef,
  type UIValue,
} from "./core";
export { dispatchCommand, measure, scrollTo, type MeasuredLayout } from "./refs";
export {
  Easing,
  withDecay,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type AnimationCallback,
  type DecayConfig,
  type EasingFunction,
  type RepeatConfig,
  type SpringConfig,
  type TimingConfig,
  type UIAnimation,
} from "./animations";
export { interpolate, interpolateColor, processColorUI } from "./colors";
export {
  KeyboardGestureArea,
  keyboardHeight,
  keyboardProgress,
  KeyboardProvider,
  type KeyboardGestureAreaProps,
  type KeyboardProviderProps,
} from "./keyboard";
export {
  createTransition,
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  FadeOutLeft,
  FadeOutRight,
  FadeOutUp,
  Keyframe,
  LayoutTransition,
  LinearTransition,
  SharedTransition,
  SlideInDown,
  SlideInLeft,
  SlideInRight,
  SlideInUp,
  SlideOutDown,
  SlideOutLeft,
  SlideOutRight,
  SlideOutUp,
  ZoomIn,
  ZoomOut,
  type KeyframeBuilder,
  type KeyframeDefinitions,
  type KeyframeStyle,
  type LayoutTransitionConfig,
  type TransitionBuilder,
  type TransitionRange,
  type TransitionRanges,
  type TransitionTransformKey,
  type TransitionValues,
} from "./transitions";
// Shared transition tags match within one (the navigation stack makes one per screen).
export { SharedTransitionBoundary } from "@vipierozan99/solid-native-core";
