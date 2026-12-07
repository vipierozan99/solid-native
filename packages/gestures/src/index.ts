// Gestures for Solid Native (docs/gestures.md): react-native-gesture-handler 3.5's native
// recognizers, driven from Solid.
export {
  createFlingGesture,
  createHoverGesture,
  createLongPressGesture,
  createManualGesture,
  createNativeGesture,
  createPanGesture,
  createPinchGesture,
  createRotationGesture,
  createTapGesture,
  Directions,
  type FlingData,
  type FlingGesture,
  type FlingOptions,
  type HoverActiveData,
  type HoverData,
  type HoverGesture,
  type HoverOptions,
  type LongPressData,
  type LongPressGesture,
  type LongPressOptions,
  type ManualGesture,
  type NativeData,
  type NativeGesture,
  type NativeOptions,
  type PanActiveData,
  type PanBeginData,
  type PanGesture,
  type GestureConfig,
  type PanOffset,
  type PanOptions,
  type PinchActiveData,
  type PinchData,
  type PinchGesture,
  type PointerData,
  type RotationActiveData,
  type RotationData,
  type RotationGesture,
  type TapData,
  type TapGesture,
  type TapOptions,
} from "./kinds";
export { competing, exclusive, simultaneous } from "./compose";
export { attachVirtualGesture, GestureDetector, InterceptingGestureDetector, VirtualGestureDetector, type GestureDetectorProps, type VirtualChild } from "./detector";
export { GestureHandlerRootView } from "./root";

import { installRootView } from "./root";

// What the renderer loads this package for: every surface in a root view.
installRootView();
export { GestureStateManager } from "./state";
export { State, TouchEventType, type GestureCallbacks, type GestureEndEvent, type GestureEvent, type GestureTouchEvent, type TouchData } from "./events";
export type { AnyGesture, CommonGestureConfig, ComposedGesture, ComposedType, HitSlop, SingleGesture } from "./gesture";
export { flushOperations } from "./native";
