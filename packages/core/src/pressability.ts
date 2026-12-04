// Ported from react-native@0.88.1 Libraries/Pressability/Pressability.js (MIT, Copyright (c)
// Meta Platforms, Inc. and affiliates). The state machine, transitions, timings and geometry
// are unchanged. Dropped: React's `event.persist()`, the test-renderer hook, performance
// telemetry, and hover/mouse handlers (desktop only; TODO with pointer events).
import type { GestureResponderEvent, HostNode, NativeSyntheticEvent } from "@solid-native/renderer";
import SoundManager from "react-native/Libraries/Components/Sound/SoundManager";
import Platform from "react-native/Libraries/Utilities/Platform";

export type Rect = { top?: number; left?: number; right?: number; bottom?: number };
export type RectOrSize = Rect | number;

export interface PressabilityConfig {
  /** Whether a press gesture can be interrupted by a parent gesture such as a scroll. Defaults to true. */
  cancelable?: boolean | null;
  disabled?: boolean | null;
  /** Amount to extend the `VisualRect` by to create `HitRect`. */
  hitSlop?: RectOrSize | null;
  /** Amount to extend the `HitRect` by to create `PressRect`. */
  pressRectOffset?: RectOrSize | null;
  android_disableSound?: boolean | null;
  /** Duration (in addition to `delayPressIn`) after which a press is a long press. Defaults to 500ms. */
  delayLongPress?: number | null;
  delayPressIn?: number | null;
  delayPressOut?: number | null;
  /** Minimum duration between `onPressIn` and `onPressOut`. Defaults to 130ms. */
  minPressDuration?: number | null;
  onBlur?: ((event: NativeSyntheticEvent) => unknown) | null;
  onFocus?: ((event: NativeSyntheticEvent) => unknown) | null;
  onLongPress?: ((event: GestureResponderEvent) => unknown) | null;
  onPress?: ((event: GestureResponderEvent) => unknown) | null;
  onPressIn?: ((event: GestureResponderEvent) => unknown) | null;
  onPressMove?: ((event: GestureResponderEvent) => unknown) | null;
  onPressOut?: ((event: GestureResponderEvent) => unknown) | null;
  /** Whether to prevent native components from becoming responder while this one is. */
  blockNativeResponder?: boolean | null;
}

export interface EventHandlers {
  onBlur: (event: NativeSyntheticEvent) => void;
  onClick: (event: GestureResponderEvent) => void;
  onFocus: (event: NativeSyntheticEvent) => void;
  onResponderGrant: (event: GestureResponderEvent) => boolean;
  onResponderMove: (event: GestureResponderEvent) => void;
  onResponderRelease: (event: GestureResponderEvent) => void;
  onResponderTerminate: (event: GestureResponderEvent) => void;
  onResponderTerminationRequest: () => boolean;
  onStartShouldSetResponder: () => boolean;
}

type TouchState =
  | "NOT_RESPONDER"
  | "RESPONDER_INACTIVE_PRESS_IN"
  | "RESPONDER_INACTIVE_PRESS_OUT"
  | "RESPONDER_ACTIVE_PRESS_IN"
  | "RESPONDER_ACTIVE_PRESS_OUT"
  | "RESPONDER_ACTIVE_LONG_PRESS_IN"
  | "RESPONDER_ACTIVE_LONG_PRESS_OUT"
  | "ERROR";

type TouchSignal =
  | "DELAY"
  | "RESPONDER_GRANT"
  | "RESPONDER_RELEASE"
  | "RESPONDER_TERMINATED"
  | "ENTER_PRESS_RECT"
  | "LEAVE_PRESS_RECT"
  | "LONG_PRESS_DETECTED";

/**
 * Press handling: activation delay, press-out when the touch leaves the press rect (and back
 * in when it returns), long press, and losing the touch to a parent (e.g. a scroll view).
 * Spread `getEventHandlers()` onto the host view; call `reset()` when it unmounts.
 *
 * Geometry: presses start within `HitRect` (the view plus `hitSlop`) and stay eligible while
 * within `PressRect` (`HitRect` plus `pressRectOffset`).
 *
 * State machine (side effects in `_performTransitionSideEffects`):
 *
 *   NOT_RESPONDER --GRANT--> INACTIVE_PRESS_IN --DELAY--> ACTIVE_PRESS_IN --long press delay--> ACTIVE_LONG_PRESS_IN
 *                            ⇅ LEAVE/ENTER_PRESS_RECT      ⇅                                     ⇅
 *                            INACTIVE_PRESS_OUT --DELAY--> ACTIVE_PRESS_OUT                      ACTIVE_LONG_PRESS_OUT
 *
 * RELEASE or TERMINATED from any responder state returns to NOT_RESPONDER; `onPress` fires
 * on RELEASE from a "press in" state.
 */
export class Pressability {
  private config!: PressabilityConfig;
  private eventHandlers: EventHandlers | null = null;
  private longPressDelayTimeout: Timeout | null = null;
  private pressDelayTimeout: Timeout | null = null;
  private pressOutDelayTimeout: Timeout | null = null;
  private responder: HostNode | null = null;
  private responderRegion: Readonly<{ bottom: number; left: number; right: number; top: number }> | null = null;
  private touchActivatePosition: Readonly<{ pageX: number; pageY: number }> | null = null;
  private touchActivateTime: number | null = null;
  private touchState: TouchState = "NOT_RESPONDER";

  constructor(config: PressabilityConfig) {
    this.configure(config);
  }

  configure(config: PressabilityConfig): void {
    this.config = config;
  }

  /** Clears pending timers and stops calling callbacks. Call on unmount. */
  reset(): void {
    this.cancelLongPressDelayTimeout();
    this.cancelPressDelayTimeout();
    this.cancelPressOutDelayTimeout();
    // Async handlers that race with unmount must not call configured callbacks.
    this.config = Object.freeze({});
  }

  getEventHandlers(): EventHandlers {
    return (this.eventHandlers ??= this.createEventHandlers());
  }

  static setLongPressDeactivationDistance(distance: number): void {
    longPressDeactivationDistance = distance;
  }

  private createEventHandlers(): EventHandlers {
    return {
      onBlur: (event) => {
        this.config.onBlur?.(event);
      },
      onFocus: (event) => {
        this.config.onFocus?.(event);
      },

      onStartShouldSetResponder: () => !this.config.disabled,

      onResponderGrant: (event) => {
        this.cancelPressOutDelayTimeout();

        this.responder = event.currentTarget;
        this.touchState = "NOT_RESPONDER";
        this.receiveSignal("RESPONDER_GRANT", event);

        const delayPressIn = normalizeDelay(this.config.delayPressIn);
        if (delayPressIn > 0) {
          this.pressDelayTimeout = setTimeout(() => this.receiveSignal("DELAY", event), delayPressIn);
        } else {
          this.receiveSignal("DELAY", event);
        }

        const delayLongPress = normalizeDelay(this.config.delayLongPress, 10, DEFAULT_LONG_PRESS_DELAY_MS - delayPressIn);
        this.longPressDelayTimeout = setTimeout(() => this.handleLongPress(event), delayLongPress + delayPressIn);

        return this.config.blockNativeResponder === true;
      },

      onResponderMove: (event) => {
        this.config.onPressMove?.(event);

        // The region may not have been measured yet.
        const responderRegion = this.responderRegion;
        if (responderRegion == null) return;

        const touch = getTouchFromPressEvent(event);
        if (touch == null) {
          this.cancelLongPressDelayTimeout();
          this.receiveSignal("LEAVE_PRESS_RECT", event);
          return;
        }

        if (this.touchActivatePosition != null) {
          const deltaX = this.touchActivatePosition.pageX - touch.pageX;
          const deltaY = this.touchActivatePosition.pageY - touch.pageY;
          if (Math.hypot(deltaX, deltaY) > longPressDeactivationDistance) {
            this.cancelLongPressDelayTimeout();
          }
        }

        if (this.isTouchWithinResponderRegion(touch, responderRegion)) {
          this.receiveSignal("ENTER_PRESS_RECT", event);
        } else {
          this.cancelLongPressDelayTimeout();
          this.receiveSignal("LEAVE_PRESS_RECT", event);
        }
      },

      onResponderRelease: (event) => {
        this.receiveSignal("RESPONDER_RELEASE", event);
      },

      onResponderTerminate: (event) => {
        this.receiveSignal("RESPONDER_TERMINATED", event);
      },

      onResponderTerminationRequest: () => this.config.cancelable ?? true,

      onClick: (event) => {
        // Clicks from pointer events would fire onPress a second time.
        if (Object.prototype.hasOwnProperty.call(event?.nativeEvent ?? {}, "pointerType")) return;
        // Non-pointer clicks (e.g. accessibility) only count on the real target, not nested pressables.
        if (event?.currentTarget !== event?.target) {
          event?.stopPropagation();
          return;
        }
        const { onPress, disabled } = this.config;
        if (onPress != null && disabled !== true) onPress(event);
      },
    };
  }

  /** Performs the transition's side effects and stores the new state; rejects invalid transitions. */
  private receiveSignal(signal: TouchSignal, event: GestureResponderEvent): void {
    const prevState = this.touchState;
    const nextState = TRANSITIONS[prevState]?.[signal];
    if (this.responder == null && signal === "RESPONDER_RELEASE") return;
    if (nextState == null || nextState === "ERROR") {
      throw new Error(`Pressability: Invalid signal \`${signal}\` for state \`${prevState}\` on responder: <<host component>>`);
    }
    if (prevState !== nextState) {
      this.performTransitionSideEffects(prevState, nextState, signal, event);
      this.touchState = nextState;
    }
  }

  private performTransitionSideEffects(
    prevState: TouchState,
    nextState: TouchState,
    signal: TouchSignal,
    event: GestureResponderEvent,
  ): void {
    if (isTerminalSignal(signal)) {
      this.touchActivatePosition = null;
      this.cancelLongPressDelayTimeout();
    }

    const isInitialTransition = prevState === "NOT_RESPONDER" && nextState === "RESPONDER_INACTIVE_PRESS_IN";
    const isActivationTransition = !isActivationSignal(prevState) && isActivationSignal(nextState);
    if (isInitialTransition || isActivationTransition) this.measureResponderRegion();

    if (isPressInSignal(prevState) && signal === "LONG_PRESS_DETECTED") {
      this.config.onLongPress?.(event);
    }

    const isPrevActive = isActiveSignal(prevState);
    const isNextActive = isActiveSignal(nextState);
    if (!isPrevActive && isNextActive) {
      this.activate(event);
    } else if (isPrevActive && !isNextActive) {
      this.deactivate(event);
    }

    if (isPressInSignal(prevState) && signal === "RESPONDER_RELEASE") {
      // Never activated (due to delays): activate and deactivate now.
      if (!isNextActive && !isPrevActive) {
        this.activate(event);
        this.deactivate(event);
      }
      const { onLongPress, onPress, android_disableSound } = this.config;
      if (onPress != null) {
        const isPressCanceledByLongPress = onLongPress != null && prevState === "RESPONDER_ACTIVE_LONG_PRESS_IN";
        if (!isPressCanceledByLongPress) {
          if (Platform.OS === "android" && android_disableSound !== true) SoundManager.playTouchSound();
          onPress(event);
        }
      }
    }

    this.cancelPressDelayTimeout();
  }

  private activate(event: GestureResponderEvent): void {
    const { pageX, pageY } = getTouchFromPressEvent(event);
    this.touchActivatePosition = { pageX, pageY };
    this.touchActivateTime = Date.now();
    this.config.onPressIn?.(event);
  }

  private deactivate(event: GestureResponderEvent): void {
    const { onPressOut } = this.config;
    if (onPressOut != null) {
      const minPressDuration = normalizeDelay(this.config.minPressDuration, 0, DEFAULT_MIN_PRESS_DURATION);
      const pressDuration = Date.now() - (this.touchActivateTime ?? 0);
      const delayPressOut = Math.max(minPressDuration - pressDuration, normalizeDelay(this.config.delayPressOut));
      if (delayPressOut > 0) {
        this.pressOutDelayTimeout = setTimeout(() => onPressOut(event), delayPressOut);
      } else {
        onPressOut(event);
      }
    }
    this.touchActivateTime = null;
  }

  private measureResponderRegion(): void {
    this.responder?.measure(this.measureCallback);
  }

  private measureCallback = (left: number, top: number, width: number, height: number, pageX: number, pageY: number) => {
    if (!left && !top && !width && !height && !pageX && !pageY) return;
    this.responderRegion = { bottom: pageY + height, left: pageX, right: pageX + width, top: pageY };
  };

  private isTouchWithinResponderRegion(
    touch: { pageX: number; pageY: number },
    responderRegion: Readonly<{ bottom: number; left: number; right: number; top: number }>,
  ): boolean {
    const hitSlop = normalizeRect(this.config.hitSlop);
    const pressRectOffset = normalizeRect(this.config.pressRectOffset);

    let regionBottom = responderRegion.bottom;
    let regionLeft = responderRegion.left;
    let regionRight = responderRegion.right;
    let regionTop = responderRegion.top;

    if (hitSlop != null) {
      if (hitSlop.bottom != null) regionBottom += hitSlop.bottom;
      if (hitSlop.left != null) regionLeft -= hitSlop.left;
      if (hitSlop.right != null) regionRight += hitSlop.right;
      if (hitSlop.top != null) regionTop -= hitSlop.top;
    }

    regionBottom += pressRectOffset?.bottom ?? DEFAULT_PRESS_RECT_OFFSETS.bottom;
    regionLeft -= pressRectOffset?.left ?? DEFAULT_PRESS_RECT_OFFSETS.left;
    regionRight += pressRectOffset?.right ?? DEFAULT_PRESS_RECT_OFFSETS.right;
    regionTop -= pressRectOffset?.top ?? DEFAULT_PRESS_RECT_OFFSETS.top;

    return touch.pageX > regionLeft && touch.pageX < regionRight && touch.pageY > regionTop && touch.pageY < regionBottom;
  }

  private handleLongPress(event: GestureResponderEvent): void {
    if (this.touchState === "RESPONDER_ACTIVE_PRESS_IN" || this.touchState === "RESPONDER_ACTIVE_LONG_PRESS_IN") {
      this.receiveSignal("LONG_PRESS_DETECTED", event);
    }
  }

  private cancelLongPressDelayTimeout(): void {
    if (this.longPressDelayTimeout != null) {
      clearTimeout(this.longPressDelayTimeout);
      this.longPressDelayTimeout = null;
    }
  }

  private cancelPressDelayTimeout(): void {
    if (this.pressDelayTimeout != null) {
      clearTimeout(this.pressDelayTimeout);
      this.pressDelayTimeout = null;
    }
  }

  private cancelPressOutDelayTimeout(): void {
    if (this.pressOutDelayTimeout != null) {
      clearTimeout(this.pressOutDelayTimeout);
      this.pressOutDelayTimeout = null;
    }
  }
}

export function normalizeRect(rectOrSize: RectOrSize | null | undefined): Rect | null | undefined {
  return typeof rectOrSize === "number"
    ? { top: rectOrSize, left: rectOrSize, right: rectOrSize, bottom: rectOrSize }
    : rectOrSize;
}

function normalizeDelay(delay: number | null | undefined, min = 0, fallback = 0): number {
  return Math.max(min, delay ?? fallback);
}

function getTouchFromPressEvent(event: GestureResponderEvent): { pageX: number; pageY: number } {
  const { changedTouches, touches } = event.nativeEvent;
  if (touches != null && touches.length > 0) return touches[0]!;
  if (changedTouches != null && changedTouches.length > 0) return changedTouches[0]!;
  return event.nativeEvent;
}

const isActiveSignal = (state: TouchState) =>
  state === "RESPONDER_ACTIVE_PRESS_IN" || state === "RESPONDER_ACTIVE_LONG_PRESS_IN";

const isActivationSignal = (state: TouchState) =>
  state === "RESPONDER_ACTIVE_PRESS_OUT" || state === "RESPONDER_ACTIVE_PRESS_IN";

const isPressInSignal = (state: TouchState) =>
  state === "RESPONDER_INACTIVE_PRESS_IN" || state === "RESPONDER_ACTIVE_PRESS_IN" || state === "RESPONDER_ACTIVE_LONG_PRESS_IN";

const isTerminalSignal = (signal: TouchSignal) => signal === "RESPONDER_TERMINATED" || signal === "RESPONDER_RELEASE";

const TRANSITIONS: Record<TouchState, Record<TouchSignal, TouchState>> = {
  NOT_RESPONDER: {
    DELAY: "ERROR",
    RESPONDER_GRANT: "RESPONDER_INACTIVE_PRESS_IN",
    RESPONDER_RELEASE: "ERROR",
    RESPONDER_TERMINATED: "ERROR",
    ENTER_PRESS_RECT: "ERROR",
    LEAVE_PRESS_RECT: "ERROR",
    LONG_PRESS_DETECTED: "ERROR",
  },
  RESPONDER_INACTIVE_PRESS_IN: {
    DELAY: "RESPONDER_ACTIVE_PRESS_IN",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_INACTIVE_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_INACTIVE_PRESS_OUT",
    LONG_PRESS_DETECTED: "ERROR",
  },
  RESPONDER_INACTIVE_PRESS_OUT: {
    DELAY: "RESPONDER_ACTIVE_PRESS_OUT",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_INACTIVE_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_INACTIVE_PRESS_OUT",
    LONG_PRESS_DETECTED: "ERROR",
  },
  RESPONDER_ACTIVE_PRESS_IN: {
    DELAY: "ERROR",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_ACTIVE_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_ACTIVE_PRESS_OUT",
    LONG_PRESS_DETECTED: "RESPONDER_ACTIVE_LONG_PRESS_IN",
  },
  RESPONDER_ACTIVE_PRESS_OUT: {
    DELAY: "ERROR",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_ACTIVE_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_ACTIVE_PRESS_OUT",
    LONG_PRESS_DETECTED: "ERROR",
  },
  RESPONDER_ACTIVE_LONG_PRESS_IN: {
    DELAY: "ERROR",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_ACTIVE_LONG_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_ACTIVE_LONG_PRESS_OUT",
    LONG_PRESS_DETECTED: "RESPONDER_ACTIVE_LONG_PRESS_IN",
  },
  RESPONDER_ACTIVE_LONG_PRESS_OUT: {
    DELAY: "ERROR",
    RESPONDER_GRANT: "ERROR",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "RESPONDER_ACTIVE_LONG_PRESS_IN",
    LEAVE_PRESS_RECT: "RESPONDER_ACTIVE_LONG_PRESS_OUT",
    LONG_PRESS_DETECTED: "ERROR",
  },
  ERROR: {
    DELAY: "NOT_RESPONDER",
    RESPONDER_GRANT: "RESPONDER_INACTIVE_PRESS_IN",
    RESPONDER_RELEASE: "NOT_RESPONDER",
    RESPONDER_TERMINATED: "NOT_RESPONDER",
    ENTER_PRESS_RECT: "NOT_RESPONDER",
    LEAVE_PRESS_RECT: "NOT_RESPONDER",
    LONG_PRESS_DETECTED: "NOT_RESPONDER",
  },
};

const DEFAULT_LONG_PRESS_DELAY_MS = 500;
const DEFAULT_PRESS_RECT_OFFSETS = { bottom: 30, left: 20, right: 20, top: 20 };
const DEFAULT_MIN_PRESS_DURATION = 130;
let longPressDeactivationDistance = 10;

type Timeout = ReturnType<typeof setTimeout>;
