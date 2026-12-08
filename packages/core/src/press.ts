import { createContext, getOwner, OBSERVE, onCleanup, useContext, type Owner } from "solid-js";
import { createTapGesture, GestureStateManager, type AnyGesture, type TapGesture } from "@vipierozan99/solid-native-gestures";
import { devWarn, isHandler, type GestureResponderEvent, type HostNode } from "@vipierozan99/solid-native-renderer";
import SoundManager from "react-native/Libraries/Components/Sound/SoundManager";
import Platform from "react-native/Libraries/Utilities/Platform";
import { KeyboardTapsContext } from "./keyboard-taps";

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

export type Rect = { top?: number; left?: number; right?: number; bottom?: number };
export type RectOrSize = Rect | number;

export interface PressConfig {
  disabled?: boolean | null;
  /** Extends where a press can start beyond the view. */
  hitSlop?: RectOrSize | null;
  /** How far beyond `hitSlop` the finger can go and still be pressing (default 20, 30 below). */
  pressRectOffset?: RectOrSize | null;
  android_disableSound?: boolean | null;
  /** Ms from press in to `onLongPress` (default 500). */
  delayLongPress?: number | null;
  /** Ms from touch down to press in. */
  delayPressIn?: number | null;
  delayPressOut?: number | null;
  /** The pressed state lasts at least this long (default 130 ms), so a quick tap shows. */
  minPressDuration?: number | null;
  onPress?: ((event: GestureResponderEvent) => unknown) | null;
  onPressIn?: ((event: GestureResponderEvent) => unknown) | null;
  onPressOut?: ((event: GestureResponderEvent) => unknown) | null;
  onLongPress?: ((event: GestureResponderEvent) => unknown) | null;
  /** Measure the view for the press rect (default true). Text spans have no frame to measure. */
  measure?: boolean;
  /** Dev: note a touch area under the platform's minimum, when measured (Pressable's). */
  checkTarget?: boolean;
  simultaneousWith?: AnyGesture | readonly AnyGesture[];
  requireToFail?: AnyGesture | readonly AnyGesture[];
  block?: AnyGesture | readonly AnyGesture[];
}

const DEFAULT_LONG_PRESS_DELAY = 500;
const DEFAULT_MIN_PRESS_DURATION = 130;
const DEFAULT_PRESS_RECT_OFFSETS = { bottom: 30, left: 20, right: 20, top: 20 };
/** Moving farther than this from where the press began cancels the long press. */
const LONG_PRESS_DEACTIVATION_DISTANCE = 10;
const NEVER = 2147483647;

type Timeout = ReturnType<typeof setTimeout>;

/**
 * A press, as RN's Pressability does it (press in after `delayPressIn`, out when the finger
 * leaves the press rect and back in when it returns, long press, a minimum pressed duration),
 * on a gesture (docs/gestures.md): a tap that never fails on its own. If any other gesture
 * activates (a scroll view, a swipe), RNGH cancels the tap and the press ends without
 * `onPress`, so a press can't fire after something else took the touch.
 *
 * `node` is the pressed view, measured when a press begins for the press rect.
 */
export function createPress(node: () => HostNode | undefined, config: PressConfig): Press {
  const parent = useContext(PressScopeContext);
  const keyboardTaps = useContext(KeyboardTapsContext);
  /**
   * Where it is with the current touch: `pressing` from its tap's begin to its end, unless a
   * press inside began (`yielded` until that one's touch ends). While `pressing`, `inside` says
   * whether the finger is within the press rect, `active` whether it's pressed in (onPressIn
   * called, onPressOut not yet), `longPressed` whether onLongPress ran.
   */
  let phase: "idle" | "pressing" | "yielded" = "idle";
  /** It made the press around it yield when its touch began: it releases it when that touch ends, however. */
  let claimed = false;
  let inside = false;
  let active = false;
  let longPressed = false;
  let size: { width: number; height: number } | undefined;
  let start: { x: number; y: number } | undefined;
  let activatedAt = 0;
  let last: GestureResponderEvent | undefined;
  // Handlers are called from events, which have no owner: a warning about one points here.
  const owner = getOwner();
  const handler = (name: "onPress" | "onPressIn" | "onPressOut" | "onLongPress") => {
    const value: unknown = config[name];
    return isHandler(name, value, owner) ? (value as (event: GestureResponderEvent) => unknown) : undefined;
  };
  /** Press in after `delayPressIn`, long press, and a press out held for `minPressDuration`. */
  const timers: { pressIn?: Timeout; longPress?: Timeout; pressOut?: Timeout } = {};
  const clear = (timer: keyof typeof timers) => {
    clearTimeout(timers[timer]);
    timers[timer] = undefined;
  };

  // Unmounted: timers that race with it must not call back.
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    clear("pressIn");
    clear("longPress");
    clear("pressOut");
  });

  const activate = (event: GestureResponderEvent) => {
    if (active || disposed) return;
    active = true;
    activatedAt = Date.now();
    handler("onPressIn")?.(event);
  };
  const deactivate = (event: GestureResponderEvent) => {
    if (!active) return;
    active = false;
    const onPressOut = handler("onPressOut");
    if (!onPressOut) return;
    const minimum = Math.max(0, config.minPressDuration ?? DEFAULT_MIN_PRESS_DURATION);
    const wait = Math.max(minimum - (Date.now() - activatedAt), Math.max(0, config.delayPressOut ?? 0));
    if (wait > 0) {
      timers.pressOut = setTimeout(() => {
        timers.pressOut = undefined;
        if (!disposed) onPressOut(event);
      }, wait);
    } else if (!disposed) onPressOut(event);
  };
  const end = (event: GestureResponderEvent | undefined) => {
    clear("pressIn");
    clear("longPress");
    if (event) deactivate(event);
    if (phase === "pressing") phase = "idle";
    inside = longPressed = false;
    start = size = last = undefined;
  };

  // Like RN's responder, only the innermost press presses: one that begins makes the presses
  // around it yield for that touch, in whichever order their gestures began.
  const scope: PressScope = {
    yield() {
      if (phase === "pressing") end(last);
      phase = "yielded";
      parent?.yield();
    },
    release() {
      if (phase === "yielded") phase = "idle";
      parent?.release();
    },
  };

  const tap = createTapGesture({
    maxDuration: NEVER,
    shouldCancelWhenOutside: false,
    get enabled() {
      return config.disabled !== true;
    },
    get hitSlop() {
      return config.hitSlop ?? undefined;
    },
    get simultaneousWith() {
      return config.simultaneousWith;
    },
    get requireToFail() {
      return config.requireToFail;
    },
    get block() {
      return config.block;
    },
    onBegin: (e) => {
      // The scroll view around keeps this touch to hide the keyboard (`keyboardShouldPersistTaps`).
      if (keyboardTaps?.consumes()) return GestureStateManager.fail(e.handlerTag);
      keyboardTaps?.handled();
      if (phase === "yielded") return;
      parent?.yield();
      claimed = parent != null;
      // A quick tap's press out still waiting: dropped, as RN's Pressability does, so it can't
      // land in the middle of this press.
      clear("pressOut");
      const view = node();
      const event = pressEvent(view, e);
      last = event;
      phase = "pressing";
      inside = true;
      longPressed = false;
      start = { x: e.absoluteX, y: e.absoluteY };
      size = undefined;
      if (config.measure !== false) {
        view?.measure((_x, _y, width, height) => {
          if (width + height <= 0) return;
          size = { width, height };
          if (dev && config.checkTarget) checkTarget(size, config, owner);
        });
      }
      const delayPressIn = Math.max(0, config.delayPressIn ?? 0);
      if (delayPressIn > 0) {
        timers.pressIn = setTimeout(() => {
          timers.pressIn = undefined;
          if (inside) activate(last ?? event);
        }, delayPressIn);
      }
      else activate(event);
      if (handler("onLongPress")) {
        const delay = Math.max(10, config.delayLongPress ?? DEFAULT_LONG_PRESS_DELAY - delayPressIn);
        timers.longPress = setTimeout(() => {
          timers.longPress = undefined;
          if (phase !== "pressing" || !inside || disposed) return;
          activate(last ?? event);
          longPressed = true;
          handler("onLongPress")?.(last ?? event);
        }, delay + delayPressIn);
      }
    },
    onTouchesMove: (e) => {
      if (phase !== "pressing") return;
      const touch = e.allTouches[0];
      if (!touch) return;
      const event = pressEvent(node(), touch);
      last = event;
      if (start && Math.hypot(touch.absoluteX - start.x, touch.absoluteY - start.y) > LONG_PRESS_DEACTIVATION_DISTANCE) {
        clear("longPress");
      }
      const nowInside = withinPressRect(touch, size, config);
      if (nowInside === inside) return;
      inside = nowInside;
      if (inside) {
        // Back in: pressed again, unless the press in delay is still running (it presses then).
        if (!timers.pressIn) activate(event);
      } else {
        clear("longPress");
        deactivate(event);
      }
    },
    // Released with nothing else having taken the touch.
    onActivate: (e) => {
      const event = pressEvent(node(), e);
      if (phase !== "pressing" || !inside) return end(event);
      // Released before the press in delay: show the press anyway.
      activate(event);
      const canceledByLongPress = longPressed && config.onLongPress != null;
      const onPress = handler("onPress");
      if (!canceledByLongPress && onPress && !disposed) {
        if (Platform.OS === "android" && config.android_disableSound !== true) SoundManager.playTouchSound();
        onPress(event);
      }
      end(event);
    },
    // Ended either way; cancelled when another gesture took the touch.
    onFinalize: (e) => {
      if (phase === "pressing") end(pressEvent(node(), e));
      if (claimed) {
        claimed = false;
        parent?.release();
      }
      phase = "idle";
    },
  });
  return { gesture: tap, scope };
}

export interface PressScope {
  /** A press inside began: stop pressing, and ignore this touch. */
  yield(): void;
  /** That press ended. */
  release(): void;
}

export interface Press {
  gesture: TapGesture;
  /** Provide it to the pressable's children (`PressScopeContext`), so presses inside take precedence. */
  scope: PressScope;
}

/** The press around: a press that begins makes it yield. */
export const PressScopeContext = createContext<PressScope | null>(null);

/** The minimum touch target: Material's 48 dp, Apple's 44 pt. */
const MIN_TARGET = Platform.OS === "ios" ? 44 : 48;

/** Dev: a touch area (the view and its `hitSlop`) under the platform's minimum is hard to hit. Advisory. */
function checkTarget(size: { width: number; height: number }, config: PressConfig, owner: Owner | null): void {
  const slop = normalizeRect(config.hitSlop) ?? {};
  const width = size.width + (slop.left ?? 0) + (slop.right ?? 0);
  const height = size.height + (slop.top ?? 0) + (slop.bottom ?? 0);
  if (width >= MIN_TARGET && height >= MIN_TARGET) return;
  devWarn(
    "SN_SMALL_TOUCH_TARGET",
    `A Pressable's touch area is ${Math.round(width)}×${Math.round(height)} dp, under the ${MIN_TARGET} dp minimum ` +
      `(${Platform.OS === "ios" ? "Apple's" : "Material's"} guideline): hard to hit. Add padding, a minimum size, or a hitSlop.`,
    { severity: "info", subject: owner, key: owner ? (OBSERVE?.ownerPath(owner)?.join(" › ") ?? "") : "" },
  );
}

/** Whether a touch at `touch` (in the view's coordinates) is within the press rect. */
function withinPressRect(touch: { x: number; y: number }, size: { width: number; height: number } | undefined, config: PressConfig): boolean {
  if (!size) return true; // not measured yet
  const slop = normalizeRect(config.hitSlop) ?? {};
  const offset = normalizeRect(config.pressRectOffset) ?? {};
  const left = -(slop.left ?? 0) - (offset.left ?? DEFAULT_PRESS_RECT_OFFSETS.left);
  const top = -(slop.top ?? 0) - (offset.top ?? DEFAULT_PRESS_RECT_OFFSETS.top);
  const right = size.width + (slop.right ?? 0) + (offset.right ?? DEFAULT_PRESS_RECT_OFFSETS.right);
  const bottom = size.height + (slop.bottom ?? 0) + (offset.bottom ?? DEFAULT_PRESS_RECT_OFFSETS.bottom);
  return touch.x > left && touch.x < right && touch.y > top && touch.y < bottom;
}

export function normalizeRect(rectOrSize: RectOrSize | null | undefined): Rect | null | undefined {
  return typeof rectOrSize === "number" ? { top: rectOrSize, left: rectOrSize, right: rectOrSize, bottom: rectOrSize } : rectOrSize;
}

/** RN's press event (a `GestureResponderEvent`) from a gesture's pointer data. */
function pressEvent(node: HostNode | undefined, e: { x: number; y: number; absoluteX: number; absoluteY: number }): GestureResponderEvent {
  const touch = {
    identifier: 0,
    pageX: e.absoluteX,
    pageY: e.absoluteY,
    locationX: e.x,
    locationY: e.y,
    target: node?.tag ?? -1,
    timestamp: Date.now(),
  };
  return {
    type: "press",
    nativeEvent: { ...touch, touches: [touch], changedTouches: [touch] },
    target: node as HostNode,
    currentTarget: node as HostNode,
    stopPropagation() {},
  };
}
