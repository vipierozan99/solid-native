import { Change, type GestureCallbacks } from "./events";
import { createGesture, type CommonGestureConfig, type Kind, type SingleGesture } from "./gesture";

// RNGH 3.5.1's gestures (src/v3/hooks/gestures/*): config names, native whitelists, renames and
// event data. Its docs describe each option.

/** Where a pointer is: in the view (`x`, `y`) and on the screen (`absoluteX`, `absoluteY`). */
export interface PointerData {
  x: number;
  y: number;
  absoluteX: number;
  absoluteY: number;
  numberOfPointers: number;
}

/** A `create<Kind>Gesture` config: the kind's own options, the common ones, and the callbacks. */
export type GestureConfig<Own, Begin, Active = Begin> = Own & CommonGestureConfig & GestureCallbacks<Begin, Active>;

// Pan

/** A pair `[negative, positive]` is a range to stay inside; a number is one side of it. */
export type PanOffset = number | readonly [number, number];

export interface PanOptions {
  /** Distance the finger must move to activate. Not with the offsets. */
  minDistance?: number;
  /** Activates once it moved this far along x (or out of this range). */
  activeOffsetX?: PanOffset;
  activeOffsetY?: PanOffset;
  /** Fails once it moved this far along x (or out of this range): a horizontal pan with `failOffsetY` leaves vertical drags to a list. */
  failOffsetX?: PanOffset;
  failOffsetY?: PanOffset;
  minPointers?: number;
  maxPointers?: number;
  minVelocity?: number;
  minVelocityX?: number;
  minVelocityY?: number;
  /** Activates only after the finger stayed down this many ms. */
  activateAfterLongPress?: number;
  averageTouches?: boolean;
  enableTrackpadTwoFingerGesture?: boolean;
}

export type PanBeginData = PointerData;
export interface PanActiveData extends PointerData {
  translationX: number;
  translationY: number;
  velocityX: number;
  velocityY: number;
  /** Since the previous update. */
  changeX: number;
  changeY: number;
}

const PAN: Kind = {
  name: "PanGestureHandler",
  keys: new Set([
    "minDist",
    "avgTouches",
    "enableTrackpadTwoFingerGesture",
    "minPointers",
    "maxPointers",
    "minVelocity",
    "minVelocityX",
    "minVelocityY",
    "activateAfterLongPress",
    "activeOffsetYStart",
    "activeOffsetYEnd",
    "activeOffsetXStart",
    "activeOffsetXEnd",
    "failOffsetYStart",
    "failOffsetYEnd",
    "failOffsetXStart",
    "failOffsetXEnd",
  ]),
  rename: { minDistance: "minDist", averageTouches: "avgTouches" },
  transform(config) {
    for (const key of ["activeOffsetX", "activeOffsetY", "failOffsetX", "failOffsetY"]) {
      const value = config[key] as PanOffset | undefined;
      if (value === undefined) continue;
      delete config[key];
      if (typeof value === "number") config[`${key}${value < 0 ? "Start" : "End"}`] = value;
      else {
        if (value[0] > 0 || value[1] < 0) throw new Error(`@vipierozan99/solid-native-gestures: ${key} is [negative, positive]`);
        config[`${key}Start`] = value[0];
        config[`${key}End`] = value[1];
      }
    }
  },
  change: Change.Translation,
};

export type PanGesture = SingleGesture<PanBeginData, PanActiveData>;
export function createPanGesture(config: GestureConfig<PanOptions, PanBeginData, PanActiveData> = {}): PanGesture {
  return createGesture(PAN, config);
}

// Tap

export interface TapOptions {
  numberOfTaps?: number;
  /** Fails if the finger moves farther than this. */
  maxDistance?: number;
  maxDeltaX?: number;
  maxDeltaY?: number;
  /** Fails if a tap lasts longer than this, in ms (default 500). */
  maxDuration?: number;
  /** Max ms between taps of a multi-tap. */
  maxDelay?: number;
  minPointers?: number;
}
export type TapData = PointerData;

const TAP: Kind = {
  name: "TapGestureHandler",
  keys: new Set(["minPointers", "numberOfTaps", "maxDeltaX", "maxDeltaY", "maxDurationMs", "maxDelayMs", "maxDist"]),
  rename: { maxDistance: "maxDist", maxDuration: "maxDurationMs", maxDelay: "maxDelayMs" },
  // A tap activates when the finger lifts, after the JS touch has ended: there's no touch left to
  // cancel, and RN logs "Can't cancel already finished gesture" for each one that asks.
  transform: (config) => {
    if (!("cancelsJSResponder" in config)) config.cancelsJSResponder = false;
  },
  change: Change.None,
};

export type TapGesture = SingleGesture<TapData>;
export function createTapGesture(config: GestureConfig<TapOptions, TapData> = {}): TapGesture {
  return createGesture(TAP, config);
}

// Long press

export interface LongPressOptions {
  /** Ms the finger must stay down (default 500). */
  minDuration?: number;
  /** Fails if the finger moves farther than this (default 10). */
  maxDistance?: number;
  numberOfPointers?: number;
}
export interface LongPressData extends PointerData {
  duration: number;
}

const LONG_PRESS: Kind = {
  name: "LongPressGestureHandler",
  keys: new Set(["minDurationMs", "maxDist", "numberOfPointers"]),
  rename: { minDuration: "minDurationMs", maxDistance: "maxDist" },
  change: Change.None,
};

export type LongPressGesture = SingleGesture<LongPressData>;
export function createLongPressGesture(config: GestureConfig<LongPressOptions, LongPressData> = {}): LongPressGesture {
  return createGesture(LONG_PRESS, config);
}

// Fling

/** Bit flags: combine with `|`. */
export const Directions = { RIGHT: 1, LEFT: 2, UP: 4, DOWN: 8 } as const;

export interface FlingOptions {
  /** `Directions` flags (default `RIGHT`). */
  direction?: number;
  numberOfPointers?: number;
}
export type FlingData = PointerData;

const FLING: Kind = {
  name: "FlingGestureHandler",
  keys: new Set(["direction", "numberOfPointers"]),
  change: Change.None,
};

export type FlingGesture = SingleGesture<FlingData>;
export function createFlingGesture(config: GestureConfig<FlingOptions, FlingData> = {}): FlingGesture {
  return createGesture(FLING, config);
}

// Pinch

export interface PinchData {
  scale: number;
  focalX: number;
  focalY: number;
  velocity: number;
  numberOfPointers: number;
}
export interface PinchActiveData extends PinchData {
  /** Ratio to the previous update's scale. */
  scaleChange: number;
}

const PINCH: Kind = { name: "PinchGestureHandler", keys: new Set(), change: Change.Scale };

export type PinchGesture = SingleGesture<PinchData, PinchActiveData>;
export function createPinchGesture(config: GestureConfig<object, PinchData, PinchActiveData> = {}): PinchGesture {
  return createGesture(PINCH, config);
}

// Rotation

export interface RotationData {
  /** Radians. */
  rotation: number;
  anchorX: number;
  anchorY: number;
  velocity: number;
  numberOfPointers: number;
}
export interface RotationActiveData extends RotationData {
  rotationChange: number;
}

const ROTATION: Kind = { name: "RotationGestureHandler", keys: new Set(), change: Change.Rotation };

export type RotationGesture = SingleGesture<RotationData, RotationActiveData>;
export function createRotationGesture(config: GestureConfig<object, RotationData, RotationActiveData> = {}): RotationGesture {
  return createGesture(ROTATION, config);
}

// Hover

export interface HoverOptions {
  /** iOS pointer effect: 0 none, 1 lift, 2 highlight. */
  effect?: number;
}
export type HoverData = PointerData;
export interface HoverActiveData extends PointerData {
  changeX: number;
  changeY: number;
}

const HOVER: Kind = { name: "HoverGestureHandler", keys: new Set(["hoverEffect"]), rename: { effect: "hoverEffect" }, change: Change.Position };

export type HoverGesture = SingleGesture<HoverData, HoverActiveData>;
export function createHoverGesture(config: GestureConfig<HoverOptions, HoverData, HoverActiveData> = {}): HoverGesture {
  return createGesture(HOVER, config);
}

// Native

export interface NativeOptions {
  /** Activates as soon as it begins. */
  shouldActivateOnStart?: boolean;
  /** Once active, no other gesture can take the touch. Scroll views want it. */
  disallowInterruption?: boolean;
  yieldsToContinuousGestures?: boolean;
  /** iOS: delays the pressed state of buttons inside (scroll views). */
  delaysChildPressedState?: boolean;
}
export interface NativeData extends PointerData {
  pointerInside: boolean;
}

const NATIVE: Kind = {
  name: "NativeViewGestureHandler",
  keys: new Set(["shouldActivateOnStart", "disallowInterruption", "yieldsToContinuousGestures", "delaysChildPressedState"]),
  change: Change.None,
};

/**
 * The gesture of a native view that handles touches itself (a scroll view, a switch, a web
 * view): it makes the view a gesture others can relate to. A detector attaches it to its only
 * child.
 */
export type NativeGesture = SingleGesture<NativeData>;
export function createNativeGesture(config: GestureConfig<NativeOptions, NativeData> = {}): NativeGesture {
  return createGesture(NATIVE, config);
}

// Manual

const MANUAL: Kind = { name: "ManualGestureHandler", keys: new Set(), change: Change.None };

/** Begins on touch and never activates by itself: drive it with `GestureStateManager`. */
export type ManualGesture = SingleGesture<PointerData>;
export function createManualGesture(config: GestureConfig<object, PointerData> = {}): ManualGesture {
  return createGesture(MANUAL, config);
}
