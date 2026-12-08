import { createRenderEffect, untrack } from "solid-js";
import { devWarn, cleanupWithOwner } from "@vipierozan99/solid-native-renderer";
import { CALLBACKS, Change, type GestureCallbacks, type Route } from "./events";
import { nextHandlerTag, schedule } from "./native";


export type HitSlop =
  | number
  | Partial<Record<"left" | "right" | "top" | "bottom" | "vertical" | "horizontal" | "width" | "height", number>>;

/** Config every gesture takes (RNGH 3's `CommonGestureConfig` and relations). */
export interface CommonGestureConfig {
  /** Default true. A disabled gesture never begins. */
  enabled?: boolean;
  /** Cancels the gesture when the finger leaves the view. */
  shouldCancelWhenOutside?: boolean;
  /** Extends (or, negative, shrinks) where the gesture can begin. */
  hitSlop?: HitSlop;
  /** Activation waits for `GestureStateManager.activate`. */
  manualActivation?: boolean;
  /** iOS: cancels the touches the view's own UIKit handling gets when this activates. */
  cancelsTouchesInView?: boolean;
  testID?: string;
  /** May be active at the same time as these. */
  simultaneousWith?: AnyGesture | readonly AnyGesture[];
  /** Begins only once these failed. */
  requireToFail?: AnyGesture | readonly AnyGesture[];
  /** These wait for this one to fail (`requireToFail`, from the other side). */
  block?: AnyGesture | readonly AnyGesture[];
}

const COMMON_KEYS = new Set([
  "enabled",
  "shouldCancelWhenOutside",
  "hitSlop",
  "activeCursor",
  "mouseButton",
  "testID",
  "cancelsTouchesInView",
  "cancelsJSResponder",
  "manualActivation",
  "userSelect",
  "enableContextMenu",
  "touchAction",
]);
const NOT_NATIVE = new Set<string>([...CALLBACKS, "simultaneousWith", "requireToFail", "block"]);

/** How a kind's config becomes the handler's native config (RNGH's whitelists and remaps). */
export interface Kind {
  /** RNGH's handler name, e.g. `PanGestureHandler`. */
  name: string;
  /** Native config keys of this kind, beyond the common ones. */
  keys: ReadonlySet<string>;
  /** Public key → native key. */
  rename?: Readonly<Record<string, string>>;
  /** Rewrites what the whitelist can't express (pan's offset pairs); runs on a copy. */
  transform?: (config: Record<string, unknown>) => void;
  change: Change;
}

const GESTURE = Symbol("gesture");

export interface SingleGesture<Begin = Record<string, unknown>, Active = Begin> {
  readonly handlerTag: number;
  /** RNGH's handler name, e.g. `PanGestureHandler`. */
  readonly type: string;
  /** @internal */
  readonly [GESTURE]: GestureInternals<Begin, Active>;
}

export type ComposedType = "simultaneous" | "exclusive" | "competing";

export interface ComposedGesture {
  readonly type: ComposedType;
  readonly gestures: readonly AnyGesture[];
  readonly handlerTags: readonly number[];
}

export type AnyGesture = SingleGesture<never, never> | ComposedGesture;

interface GestureInternals<Begin, Active> {
  kind: Kind;
  config: CommonGestureConfig & GestureCallbacks<Begin, Active>;
  /** Callbacks are worklets: events go to the UI runtime. */
  ui: boolean;
  /** The worklet callbacks, captured when the gesture was made (UI gestures only). */
  uiCallbacks: GestureCallbacks<Begin, Active>;
}

export function isComposed(gesture: AnyGesture): gesture is ComposedGesture {
  return "gestures" in gesture;
}

export function internals(gesture: SingleGesture<never, never>): GestureInternals<never, never> {
  return gesture[GESTURE];
}

/** The single gestures in `gesture`, depth first. */
export function flatten(gesture: AnyGesture): SingleGesture<never, never>[] {
  return isComposed(gesture) ? gesture.gestures.flatMap(flatten) : [gesture];
}

/**
 * The route a detector gives `gesture`'s events: its JS callbacks are read when an event comes
 * (a `props` getter gets the latest), its worklets are the ones captured at creation.
 */
export function routeOf(gesture: SingleGesture<never, never>): Route {
  const { kind, config, ui, uiCallbacks } = internals(gesture);
  if (ui) return { tag: gesture.handlerTag, change: kind.change, callbacks: uiCallbacks as Route["callbacks"] };
  const callbacks = {} as Record<string, unknown>;
  for (const name of CALLBACKS) {
    Object.defineProperty(callbacks, name, { enumerable: true, get: () => (config as Record<string, unknown>)[name] });
  }
  return { tag: gesture.handlerTag, change: kind.change, callbacks: callbacks as Route["callbacks"] };
}

function isWorklet(value: unknown): boolean {
  return typeof value === "function" && "__workletHash" in value;
}

/**
 * Makes a gesture of `kind`: a native handler that lives as long as the current owner. Config
 * keys are read reactively (a getter that changes sends the new config); callbacks are read
 * when events come, and are either all worklets (run on the UI thread) or none.
 */
export function createGesture<Begin, Active>(
  kind: Kind,
  config: CommonGestureConfig & GestureCallbacks<Begin, Active>,
): SingleGesture<Begin, Active> {
  const handlerTag = nextHandlerTag();
  const uiCallbacks: Record<string, unknown> = {};
  let worklets = 0;
  let functions = 0;
  untrack(() => {
    for (const name of CALLBACKS) {
      const callback = (config as Record<string, unknown>)[name];
      if (callback === undefined) continue;
      if (isWorklet(callback)) {
        worklets++;
        uiCallbacks[name] = callback;
      } else functions++;
    }
  });
  if (worklets > 0 && functions > 0) {
    throw new Error(
      `@vipierozan99/solid-native-gestures: a ${kind.name}'s callbacks must all be worklets (UI thread) or all plain functions (JS). Mark every callback "worklet", or none, and call JS from a worklet with scheduleOnRN.`,
    );
  }
  const ui = worklets > 0;

  schedule((module) => module.createGestureHandler(kind.name, handlerTag, {}));
  createRenderEffect(
    () => nativeConfig(kind, config, ui),
    (next) => schedule((module) => module.setGestureHandlerConfig(handlerTag, next)),
  );
  cleanupWithOwner(
    () => schedule((module) => module.dropGestureHandler(handlerTag)),
    "@vipierozan99/solid-native-gestures",
    () =>
      `@vipierozan99/solid-native-gestures: a ${kind.name} gesture was made with no owner (after an await, or in an event handler or timer), ` +
      `so its native handler is never dropped. Make it while the component is created, or inside a root.`,
  );

  return {
    handlerTag,
    type: kind.name,
    [GESTURE]: { kind, config, ui, uiCallbacks: uiCallbacks as GestureCallbacks<Begin, Active> },
  };
}

/** The handler's native config: RNGH 3's `prepareConfigForNativeSide`. Reads `config` (tracked). */
export function nativeConfig(kind: Kind, config: object, ui: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {
    dispatchesReanimatedEvents: ui,
    needsPointerData:
      "onTouchesDown" in config || "onTouchesMove" in config || "onTouchesUp" in config || "onTouchesCancel" in config,
  };
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(config)) {
    if (NOT_NATIVE.has(key)) continue;
    const value = (config as Record<string, unknown>)[key];
    if (value !== undefined) copy[kind.rename?.[key] ?? key] = value;
  }
  kind.transform?.(copy);
  for (const [key, value] of Object.entries(copy)) {
    if (COMMON_KEYS.has(key) || kind.keys.has(key)) out[key] = key === "hitSlop" ? normalizeHitSlop(value as HitSlop) : value;
    else devWarn("SN_UNKNOWN_GESTURE_OPTION", `${key} isn't a ${kind.name} option; ignored.`, { key: `${kind.name}.${key}` });
  }
  return out;
}

/** RNGH's canonical hit slop: a number, or `[left, top, right, bottom, width, height]`. */
export function normalizeHitSlop(hitSlop: HitSlop): number | (number | null)[] {
  if (typeof hitSlop === "number") return hitSlop;
  const { horizontal, vertical } = hitSlop;
  return [
    hitSlop.left ?? horizontal ?? null,
    hitSlop.top ?? vertical ?? null,
    hitSlop.right ?? horizontal ?? null,
    hitSlop.bottom ?? vertical ?? null,
    hitSlop.width ?? null,
    hitSlop.height ?? null,
  ];
}
