// React Native's event types, on Solid Native's events: the same `nativeEvent` payloads (RN's
// types), with the renderer's `target` and `currentTarget` (host nodes, not components).
import type * as RN from "react-native";
import type { NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";

export type LayoutRectangle = RN.LayoutRectangle;
/** `onLayout`: `nativeEvent.layout` is `{ x, y, width, height }`, in dp. */
export type LayoutChangeEvent = NativeSyntheticEvent<{ layout: LayoutRectangle }>;
export type NativeScrollEvent = RN.NativeScrollEvent;
/** `Text`'s `onTextLayout`: `nativeEvent.lines`, each line's text and frame, with font metrics. */
export type TextLayoutEvent = NativeSyntheticEvent<RN.TextLayoutEvent["nativeEvent"]>;
/** `onScroll` and the other scroll events: `contentOffset`, `contentSize`, `layoutMeasurement`, … */
export type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
export type TextInputChangeEvent = NativeSyntheticEvent<RN.TextInputChangeEvent["nativeEvent"]>;
export type TextInputFocusEvent = NativeSyntheticEvent<RN.TextInputFocusEvent["nativeEvent"]>;
export type TextInputBlurEvent = NativeSyntheticEvent<RN.TextInputBlurEvent["nativeEvent"]>;
export type TextInputSubmitEditingEvent = NativeSyntheticEvent<RN.TextInputSubmitEditingEvent["nativeEvent"]>;
export type TextInputEndEditingEvent = NativeSyntheticEvent<RN.TextInputEndEditingEvent["nativeEvent"]>;
export type TextInputSelectionChangeEvent = NativeSyntheticEvent<RN.TextInputSelectionChangeEvent["nativeEvent"]>;
export type TextInputKeyPressEvent = NativeSyntheticEvent<RN.TextInputKeyPressEvent["nativeEvent"]>;
export type TextInputContentSizeChangeEvent = NativeSyntheticEvent<RN.TextInputContentSizeChangeEvent["nativeEvent"]>;
