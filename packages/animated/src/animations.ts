/**
 * Animations for UI values: `x.set(withTiming(100))`, from JS or from a worklet. They're plain
 * descriptions; the graph (graph.ts) runs them on the UI thread, a step per frame, and a new
 * `set` on the value cancels the running one. `withDelay`, `withSequence` and `withRepeat`
 * compose them.
 *
 * Numbers animate; so do colors (strings), channel by channel (not with `withDecay`).
 */

/** Runs on the UI thread when an animation ends: `finished` is false if it was cancelled. */
export type AnimationCallback = (finished: boolean) => void;

export type EasingFunction = (t: number) => number;

export interface TimingConfig {
  /** Milliseconds; default 300. */
  duration?: number;
  /** A worklet mapping 0..1 progress; default `Easing.inOut(Easing.quad)`. */
  easing?: EasingFunction;
}

export interface SpringConfig {
  /** Default 1. */
  mass?: number;
  /** Default 100. */
  stiffness?: number;
  /** Default 10. */
  damping?: number;
  /** Units per second at the start. Default: the velocity of the animation it replaces, or 0. */
  velocity?: number;
  /** Ends the spring the first time it reaches the target. Default false. */
  overshootClamping?: boolean;
  /** At rest when nearer the target than this, and slower than `restSpeedThreshold`. Default 0.01. */
  restDisplacementThreshold?: number;
  /** Units per second. Default 2. */
  restSpeedThreshold?: number;
}

export interface DecayConfig {
  /** Units per second at the start. Default: the velocity of the animation it replaces, or 0. */
  velocity?: number;
  /** The share of the velocity kept per millisecond. Default 0.998; 0.99 stops sooner. */
  deceleration?: number;
  /** Stops at these bounds, `[min, max]`, instead of going past them. */
  clamp?: [number, number];
  /** Units per second below which it stops. Default 1. */
  restSpeedThreshold?: number;
}

export interface RepeatConfig {
  animation: UIAnimation<unknown>;
  /** Runs; 0 or less repeats until cancelled. */
  count: number;
  reverse: boolean;
}

/**
 * What `withTiming`, `withSpring`, `withDecay` and the composing functions return; `set`
 * accepts it in place of a value. A plain description: the graph runs it.
 */
export interface UIAnimation<T> {
  readonly __solidAnimation: "timing" | "spring" | "decay" | "delay" | "sequence" | "repeat";
  /** Where it ends; a decay doesn't know (undefined). */
  readonly to: T;
  readonly config:
    | TimingConfig
    | SpringConfig
    | DecayConfig
    | { delay: number; animation: UIAnimation<T> }
    | { animations: UIAnimation<T>[] }
    | RepeatConfig;
  readonly callback?: AnimationCallback;
}

export function withTiming<T extends number | string>(
  to: T,
  config: TimingConfig = {},
  callback?: AnimationCallback,
): UIAnimation<T> {
  "worklet";
  return { __solidAnimation: "timing", to, config, callback };
}

export function withSpring(to: number, config: SpringConfig = {}, callback?: AnimationCallback): UIAnimation<number> {
  "worklet";
  return { __solidAnimation: "spring", to, config, callback };
}

/**
 * Keeps moving with a velocity that dies down (a fling): `velocity` decays by `deceleration`
 * per millisecond until it's below `restSpeedThreshold`, or the value reaches a `clamp` bound.
 * Numbers only.
 */
export function withDecay(config: DecayConfig = {}, callback?: AnimationCallback): UIAnimation<number> {
  "worklet";
  return { __solidAnimation: "decay", to: undefined as unknown as number, config, callback };
}

/** Starts `animation` after `delay` ms; the value holds still until then. */
export function withDelay<T>(delay: number, animation: UIAnimation<T>): UIAnimation<T> {
  "worklet";
  return { __solidAnimation: "delay", to: animation.to, config: { delay, animation }, callback: animation.callback };
}

/**
 * Runs the animations one after another, each from where the last ended (and, for a spring or
 * decay, with its velocity). Each one's callback runs when it ends; on a cancel, the running
 * one's and those not started get `false`.
 */
export function withSequence<T>(...animations: UIAnimation<T>[]): UIAnimation<T> {
  "worklet";
  const last = animations[animations.length - 1];
  return { __solidAnimation: "sequence", to: last ? last.to : (undefined as T), config: { animations } };
}

/**
 * Runs `animation` `count` times (0 or less: until cancelled), each from the value it started
 * from; with `reverse`, every other run goes back to it instead (timing, spring and delay only:
 * the others aren't reversed). The animation's own callback runs after each run; `callback`
 * once, at the end or on a cancel.
 */
export function withRepeat<T>(
  animation: UIAnimation<T>,
  count = 2,
  reverse = false,
  callback?: AnimationCallback,
): UIAnimation<T> {
  "worklet";
  return { __solidAnimation: "repeat", to: animation.to, config: { animation, count, reverse }, callback };
}

/**
 * y at x = `t` on the curve (0,0) (x1,y1) (x2,y2) (1,1): solves x by Newton, then bisection.
 * Above `Easing`: the worklets plugin turns a worklet function declaration into an assignment,
 * which isn't hoisted, and `Easing`'s worklets capture it when they're created.
 */
function cubicBezier(x1: number, y1: number, x2: number, y2: number, t: number): number {
  "worklet";
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const ay = 3 * y1 - 3 * y2 + 1;
  const by = 3 * y2 - 6 * y1;
  const cy = 3 * y1;
  const x = (s: number) => ((ax * s + bx) * s + cx) * s;
  let s = t;
  for (let i = 0; i < 8; i++) {
    const error = x(s) - t;
    if (Math.abs(error) < 1e-6) return ((ay * s + by) * s + cy) * s;
    const slope = (3 * ax * s + 2 * bx) * s + cx;
    if (Math.abs(slope) < 1e-6) break;
    s -= error / slope;
  }
  let lo = 0;
  let hi = 1;
  s = t;
  for (let i = 0; i < 30; i++) {
    const value = x(s);
    if (Math.abs(value - t) < 1e-6) break;
    if (value < t) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  return ((ay * s + by) * s + cy) * s;
}

/** Easing worklets for `withTiming`. */
export const Easing = {
  linear: function linearEasing(t: number): number {
    "worklet";
    return t;
  },
  quad: function quadEasing(t: number): number {
    "worklet";
    return t * t;
  },
  cubic: function cubicEasing(t: number): number {
    "worklet";
    return t * t * t;
  },
  sin: function sinEasing(t: number): number {
    "worklet";
    return 1 - Math.cos((t * Math.PI) / 2);
  },
  circle: function circleEasing(t: number): number {
    "worklet";
    return 1 - Math.sqrt(1 - t * t);
  },
  exp: function expEasing(t: number): number {
    "worklet";
    return t === 0 ? 0 : Math.pow(2, 10 * (t - 1));
  },
  /** CSS's `ease`. */
  ease: function easeEasing(t: number): number {
    "worklet";
    return cubicBezier(0.25, 0.1, 0.25, 1, t);
  },
  /** A CSS cubic-bezier timing function. */
  bezier: function bezierEasing(x1: number, y1: number, x2: number, y2: number): EasingFunction {
    "worklet";
    const fn = (t: number) => {
      "worklet";
      return cubicBezier(x1, y1, x2, y2, t);
    };
    (fn as { __easing?: unknown }).__easing = ["bezier", x1, y1, x2, y2];
    return fn;
  },
  in: function easeIn(easing: EasingFunction): EasingFunction {
    "worklet";
    return easing;
  },
  out: function easeOut(easing: EasingFunction): EasingFunction {
    "worklet";
    const fn = (t: number) => {
      "worklet";
      return 1 - easing(1 - t);
    };
    (fn as { __easing?: unknown }).__easing = ["out", (easing as { __easing?: unknown }).__easing];
    return fn;
  },
  inOut: function easeInOut(easing: EasingFunction): EasingFunction {
    "worklet";
    const fn = (t: number) => {
      "worklet";
      return t < 0.5 ? easing(t * 2) / 2 : 1 - easing((1 - t) * 2) / 2;
    };
    (fn as { __easing?: unknown }).__easing = ["inOut", (easing as { __easing?: unknown }).__easing];
    return fn;
  },
};

// What native layout transitions (cpp/LayoutAnimator.cpp) run instead of an easing worklet,
// which C++ can't call: `easingDescriptor` reads it.
for (const name of ["linear", "quad", "cubic", "sin", "circle", "exp", "ease"] as const) {
  (Easing[name] as { __easing?: unknown }).__easing = [name];
}

/**
 * An easing as native layout transitions take it (`["out", ["quad"]]`), or undefined for one
 * that isn't built from `Easing`'s functions (a custom worklet).
 */
export function easingDescriptor(easing: EasingFunction): unknown[] | undefined {
  const descriptor = (easing as { __easing?: unknown }).__easing;
  const valid = (d: unknown): boolean =>
    Array.isArray(d) && typeof d[0] === "string" && (d.length !== 2 || typeof d[1] === "number" || valid(d[1]));
  return valid(descriptor) ? (descriptor as unknown[]) : undefined;
}
