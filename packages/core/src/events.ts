// React Native's event types, on Solid Native's events: the same `nativeEvent` payloads (RN's
// types), with the renderer's `target` and `currentTarget` (host nodes, not components).
import type * as RN from "react-native";
import type { NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";

type Payload<E> = E extends { nativeEvent: infer P } ? P : never;

export type LayoutRectangle = RN.LayoutRectangle;
/** `onLayout`: `nativeEvent.layout` is `{ x, y, width, height }`, in dp. */
export type LayoutChangeEvent = NativeSyntheticEvent<{ layout: LayoutRectangle }>;
export type NativeScrollEvent = RN.NativeScrollEvent;
/** `onScroll` and the other scroll events: `contentOffset`, `contentSize`, `layoutMeasurement`, … */
export type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;
export type TextInputChangeEvent = NativeSyntheticEvent<Payload<RN.TextInputChangeEvent>>;
export type TextInputFocusEvent = NativeSyntheticEvent<Payload<RN.TextInputFocusEvent>>;
export type TextInputBlurEvent = NativeSyntheticEvent<Payload<RN.TextInputBlurEvent>>;
export type TextInputSubmitEditingEvent = NativeSyntheticEvent<Payload<RN.TextInputSubmitEditingEvent>>;
export type TextInputEndEditingEvent = NativeSyntheticEvent<Payload<RN.TextInputEndEditingEvent>>;
export type TextInputSelectionChangeEvent = NativeSyntheticEvent<Payload<RN.TextInputSelectionChangeEvent>>;
export type TextInputKeyPressEvent = NativeSyntheticEvent<Payload<RN.TextInputKeyPressEvent>>;
export type TextInputContentSizeChangeEvent = NativeSyntheticEvent<Payload<RN.TextInputContentSizeChangeEvent>>;
