import {
  afterCommit,
  beforeCommit,
  registerPropHandler,
  setProp,
  setTransitionStyle,
  surfaceOverlays,
  type EnterContext,
  type ExitContext,
  whenCreated,
  type HostNode,
} from "@vipierozan99/solid-native-renderer";
import { onCleanup, runWithOwner, useContext } from "solid-js";
import { SharedTransitionScopeContext, type SharedTransitionScope } from "@vipierozan99/solid-native-core";
import Dimensions from "react-native/Libraries/Utilities/Dimensions";
import {
  Easing,
  easingDescriptor,
  withDelay,
  withSpring,
  withTiming,
  type EasingFunction,
  type SpringConfig,
  type UIAnimation,
} from "./animations";
import { interpolateColor, parseColor } from "./colors";
import { createUIMemo, createUIValue, driveNative, getBridge, watchUI, type UIBridge, type UIMemo, type UIValue } from "./core";

/**
 * Transitions (docs/transitions.md):
 * - `layout={LinearTransition}`: a view's frame changes animate (native, cpp/LayoutAnimator.cpp).
 * - `entering={FadeIn}` / `exiting={FadeOut}`: a view animates in when Solid inserts it, and out
 *   when Solid removes it (the renderer keeps it as a ghost until the exit ends).
 * - `sharedTransitionTag="photo"`: a view mounted while another with the same tag is (or was
 *   just) on screen flies from where that one is.
 */

// ---------------------------------------------------------------------------------------------
// Layout transitions

/** What native gets for a layout transition (cpp/LayoutAnimator.cpp, `Config::parse`). */
export interface LayoutTransitionConfig {
  type: "timing" | "spring";
  duration?: number;
  delay?: number;
  easing?: unknown[];
  mass?: number;
  stiffness?: number;
  damping?: number;
  overshootClamping?: boolean;
  restDisplacementThreshold?: number;
  restSpeedThreshold?: number;
  /**
   * `frame` (default): origin and size animate, children keep their final layout; `position`:
   * the size changes at once; `reflow`: the size animates through layout, so children and
   * siblings lay out again each frame (costs a layout per frame).
   */
  mode?: "frame" | "position" | "reflow";
  /**
   * A view that moves to another parent flies inside the surface's overlay, above everything
   * (default true; the mount pipeline's `OverlayLifts`).
   */
  overlay?: boolean;
  /**
   * Shared transitions: both views fly in the overlay, each scaled (not laid out again) to the
   * flight's rect, the counterpart fading out as this one fades in. Default false: the view
   * morphs, its frame, opacity, background color and corner radii going from the counterpart's.
   */
  crossfade?: boolean;
  /** Set per node from `LayoutTransition.progress`: the id of the UI value native follows. */
  progress?: number;
}

/**
 * A layout transition, for the `layout` and `sharedTransitionStyle` props. Immutable: each
 * method returns a new one. `LinearTransition` is the default one to start from.
 */
export class LayoutTransition {
  constructor(
    readonly config: LayoutTransitionConfig,
    /** `progress`'s UI value, which each node using the transition drives native with. */
    readonly driver?: UIMemo<number>,
  ) {}

  private with(change: Partial<LayoutTransitionConfig>): LayoutTransition {
    return new LayoutTransition({ ...this.config, ...change }, this.driver);
  }

  /** A timing of `ms` milliseconds (turns a spring back into a timing). */
  duration(ms: number): LayoutTransition {
    return this.with({ type: "timing", duration: ms });
  }

  /** An easing built from `Easing`'s functions; a custom worklet can't run natively. */
  easing(easing: EasingFunction): LayoutTransition {
    const descriptor = easingDescriptor(easing);
    if (!descriptor) {
      throw new Error("Layout transitions run natively: use an easing built from Easing's functions, not a custom worklet.");
    }
    return this.with({ type: "timing", easing: descriptor });
  }

  /** Waits `ms` before starting (not when it retargets a running transition). */
  delay(ms: number): LayoutTransition {
    return this.with({ delay: ms });
  }

  /** A spring, with `withSpring`'s parameters. A spring that retargets keeps its velocity. */
  springify(config: Omit<SpringConfig, "velocity"> = {}): LayoutTransition {
    return this.with({ ...config, type: "spring" });
  }

  damping(damping: number): LayoutTransition {
    return this.with({ type: "spring", damping });
  }

  stiffness(stiffness: number): LayoutTransition {
    return this.with({ type: "spring", stiffness });
  }

  mass(mass: number): LayoutTransition {
    return this.with({ type: "spring", mass });
  }

  /** Animates the position only; the size changes at once (no stretched content). */
  position(): LayoutTransition {
    return this.with({ mode: "position" });
  }

  /**
   * Animates the size through layout: children rewrap and siblings move with it each frame
   * (an accordion whose content shouldn't stretch). A layout pass per frame, so keep it to a few
   * views; the origin animates as in `position()`.
   */
  reflow(): LayoutTransition {
    return this.with({ mode: "reflow" });
  }

  /**
   * Whether a view that moves to another parent (or a shared transition) flies inside the
   * surface's overlay, drawn above everything, instead of inside its new parent, where its
   * siblings and the parent's clipping cover it. Default on.
   */
  overlay(on = true): LayoutTransition {
    return this.with({ overlay: on });
  }

  /**
   * For `sharedTransitionStyle`: both views fly over everything, each scaled to the flight's
   * rect (content scales, as on the web, rather than laying out again), the counterpart fading
   * out as this one fades in. Without it the view morphs from its counterpart.
   */
  crossfade(on = true): LayoutTransition {
    return this.with({ crossfade: on });
  }

  /**
   * Follows `value` (0 → 1, a UI value or memo; a gesture's progress) instead of a clock: the
   * view sits between where it was and where it goes at that fraction, through the easing if
   * there's one. A frame change while it's partway keeps the view where it is. Ends at 1.
   */
  progress(value: UIMemo<number>): LayoutTransition {
    return new LayoutTransition({ ...this.config, type: "timing" }, value);
  }
}

/** A 300 ms ease-in-out timing of the frame: the default layout transition. */
export const LinearTransition = new LayoutTransition({ type: "timing", duration: 300 });

function layoutConfig(value: unknown): LayoutTransitionConfig | null {
  if (value instanceof LayoutTransition) return value.config;
  if (value === true) return LinearTransition.config;
  return null;
}

/** Native views to animate: Fabric would flatten a view that only has layout styles. */
function keepNativeView(node: HostNode): void {
  if (!("collapsable" in node.nativeProps)) setProp(node, "collapsable", false);
}

/**
 * Native keeps a node's config by its ShadowNodeFamily (cpp/LayoutAnimator.cpp, `setTransition`):
 * for every clone, and for as long as the node lives, removed or not. Sent before the commit it's
 * for: at once if the node exists natively, else right after the commit's `createNode`
 * (docs/transitions.md, decision 26).
 */
function sendConfig(node: HostNode, config: LayoutTransitionConfig | null): void {
  whenCreated(node, (shadow) => getBridge().setTransition(node, shadow, config));
}

/**
 * What native gets for `value` on `node`: with a progress driver, the node drives native with it
 * (under its owner) and the config names it. A node keeps its drive while the driver is the same.
 */
function nodeConfig(node: HostNode, slot: string, value: unknown): LayoutTransitionConfig | null {
  const config = layoutConfig(value);
  const driver = value instanceof LayoutTransition ? value.driver : undefined;
  const key = `${node.tag}:${slot}`;
  const drive = drives.get(key);
  if (drive && drive.driver !== driver) {
    drive.stop();
    drives.delete(key);
  }
  if (!config || !driver) return config;
  let current = drives.get(key);
  if (!current) {
    const start = () => driveNative(driver);
    const { id, stop } = node.owner ? runWithOwner(node.owner, start)! : start();
    current = { driver, id, stop };
    drives.set(key, current);
    if (node.owner) runWithOwner(node.owner, () => onCleanup(() => drives.delete(key)));
  }
  return { ...config, progress: current.id };
}
const drives = new Map<string, { driver: UIMemo<number>; id: number; stop(): void }>();

/**
 * The surfaces' overlays, for views flying across parents: every surface's, made at the next
 * commit (a node may not be in its surface yet: Solid inserts a screen into its root after the
 * commit its props were set for). The renderer marks each with a nativeID, by which native's
 * mount pipeline finds it; it may come in the same commit as the first flight.
 */
function useOverlay(): void {
  if (overlaysPending) return;
  overlaysPending = true;
  beforeCommit(() => {
    overlaysPending = false;
    surfaceOverlays();
  });
}
let overlaysPending = false;

/** Native's animator, made before the first commit that carries a transition prop. */
function installTransitions(): void {
  if (installed) return;
  installed = true;
  getBridge().installTransitions();
}
let installed = false;

const configured = new WeakSet<HostNode>();

registerPropHandler("layout", (node, value) => {
  const config = nodeConfig(node, "layout", value);
  if (!config && !configured.has(node)) return;
  installTransitions();
  if (config) {
    keepNativeView(node);
    configured.add(node);
    if (config.overlay !== false) useOverlay();
  } else configured.delete(node);
  sendConfig(node, config);
});

// ---------------------------------------------------------------------------------------------
// Entering and exiting

/** A transition value's `[from, to]`. */
export type TransitionRange = [from: number, to: number];

/** What a preset gets: the window's size, the node's own style, and for exits its last frame. */
export interface TransitionValues {
  window: { width: number; height: number };
  style: Readonly<Record<string, unknown>>;
  frame?: { x: number; y: number; width: number; height: number };
}

/** The style keys a preset animates, each from → to: `opacity`, and the transforms below. */
export type TransitionRanges = Partial<Record<"opacity" | TransitionTransformKey, TransitionRange>>;
/** The transforms a preset can animate. */
export type TransitionTransformKey = "translateX" | "translateY" | "scale" | "scaleX" | "scaleY";
const TRANSFORM_KEYS = new Set<string>(["translateX", "translateY", "scale", "scaleX", "scaleY"]);

interface Motion {
  type: "timing" | "spring";
  duration: number;
  easing?: EasingFunction;
  spring: Omit<SpringConfig, "velocity">;
  delay: number;
  callback?: (finished: boolean) => void;
  /** Follows this UI value (0 → 1) instead of animating; `.progress()`. */
  driver?: UIMemo<number>;
}

/**
 * An entering or exiting animation, for the `entering` and `exiting` props: call it with the
 * renderer's context, or chain a method for a variant (each returns a new one).
 */
export interface TransitionBuilder {
  (context: EnterContext | ExitContext): void;
  /** A timing of `ms` milliseconds (turns a spring back into a timing). Default 300. */
  duration(ms: number): TransitionBuilder;
  /** An easing worklet (`Easing.out(Easing.cubic)`). */
  easing(easing: EasingFunction): TransitionBuilder;
  delay(ms: number): TransitionBuilder;
  /** A spring, with `withSpring`'s parameters, instead of a timing. */
  springify(config?: Omit<SpringConfig, "velocity">): TransitionBuilder;
  damping(damping: number): TransitionBuilder;
  stiffness(stiffness: number): TransitionBuilder;
  mass(mass: number): TransitionBuilder;
  /** Called on JS when it ends: `finished` is false if it was cut short (the node went away). */
  withCallback(callback: (finished: boolean) => void): TransitionBuilder;
  /**
   * Follows `value` (0 → 1, a UI value or memo; a gesture's progress) instead of a timing or
   * spring, through the easing if there's one, and ends when it reaches 1. An exit can't be
   * undone: the node is already gone for Solid.
   */
  progress(value: UIMemo<number>): TransitionBuilder;
}

/**
 * Makes a transition from `ranges`: the style keys to animate and their values at the start and
 * end. Entering presets end at the node's own values; exiting ones start from them.
 */
export function createTransition(ranges: (values: TransitionValues) => TransitionRanges): TransitionBuilder {
  return builder(rangeStyle(ranges), { type: "timing", duration: 300, spring: {}, delay: 0 });
}

/**
 * The style a transition lays over the node, given its progress (0 → 1, a spring may overshoot):
 * UI memos of it, transforms in `transform`.
 */
type TransitionStyle = (values: TransitionValues, progress: UIMemo<number>) => Record<string, unknown>;

function rangeStyle(ranges: (values: TransitionValues) => TransitionRanges): TransitionStyle {
  return (values, progress) => {
    const style: Record<string, unknown> = {};
    const transform: Record<string, unknown>[] = [];
    for (const [key, range] of Object.entries(ranges(values))) {
      if (!range) continue;
      const [from, to] = range;
      const value = createUIMemo(() => {
        "worklet";
        return from + (to - from) * progress();
      });
      if (TRANSFORM_KEYS.has(key)) transform.push({ [key]: value });
      else style[key] = value;
    }
    if (transform.length > 0) style.transform = transform;
    return style;
  };
}

function builder(styleOf: TransitionStyle, motion: Motion): TransitionBuilder {
  const run = ((context: EnterContext | ExitContext) => start(context, styleOf, motion)) as TransitionBuilder;
  const next = (change: Partial<Motion>) => builder(styleOf, { ...motion, ...change });
  run.duration = (duration) => next({ type: "timing", duration });
  run.easing = (easing) => next({ type: "timing", easing });
  run.delay = (delay) => next({ delay });
  run.springify = (spring = {}) => next({ type: "spring", spring: { ...motion.spring, ...spring } });
  run.damping = (damping) => next({ type: "spring", spring: { ...motion.spring, damping } });
  run.stiffness = (stiffness) => next({ type: "spring", spring: { ...motion.spring, stiffness } });
  run.mass = (mass) => next({ type: "spring", spring: { ...motion.spring, mass } });
  run.withCallback = (callback) => next({ callback });
  run.progress = (driver) => next({ driver });
  return run;
}

/**
 * Runs a transition: one progress value goes 0 → 1 (a spring may overshoot), and each style key
 * is a UI memo of it (`styleOf`), laid over the node's style until the end.
 */
function start(context: EnterContext | ExitContext, styleOf: TransitionStyle, motion: Motion): void {
  const values: TransitionValues = { window: windowSize(), style: context.style };
  if ("frame" in context) values.frame = context.frame;
  const driver = motion.driver;
  const easing = motion.easing;
  const value = driver ? undefined : createUIValue(0);
  const progress: UIMemo<number> = driver
    ? createUIMemo(() => {
        "worklet";
        const p = Math.min(Math.max(driver(), 0), 1);
        return easing ? easing(p) : p;
      })
    : value!;
  context.setStyle(styleOf(values, progress));

  // 1 when it finished, 2 when it was cancelled.
  const ended: UIMemo<number> = driver
    ? createUIMemo(() => {
        "worklet";
        return driver() >= 1 ? 1 : 0;
      })
    : animate(value!, motion);
  let over = false;
  const finish = (finished: boolean) => {
    if (over) return;
    over = true;
    stop();
    context.done();
    motion.callback?.(finished);
  };
  const stop = watchUI(ended, (state) => {
    if (state !== 0) finish(state === 1);
  });
}

/** Animates `progress` 0 → 1 with `motion`; the returned value turns 1 when it finished, 2 when it was cancelled. */
function animate(progress: UIValue<number>, motion: Motion): UIMemo<number> {
  const ended = createUIValue(0);
  const callback = (finished: boolean) => {
    "worklet";
    ended.set(finished ? 1 : 2);
  };
  let animation: UIAnimation<number> =
    motion.type === "spring"
      ? withSpring(1, motion.spring, callback)
      : withTiming(1, motion.easing ? { duration: motion.duration, easing: motion.easing } : { duration: motion.duration }, callback);
  if (motion.delay > 0) animation = withDelay(motion.delay, animation);
  progress.set(animation);
  return ended;
}

function windowSize(): { width: number; height: number } {
  const { width, height } = Dimensions.get("window");
  return { width, height };
}

const opacityOf = (style: Readonly<Record<string, unknown>>) => (typeof style.opacity === "number" ? style.opacity : 1);

/** An entering preset: `offset` gives where it starts, it ends at the node's own values. */
const enter = (offset: (values: TransitionValues) => TransitionRanges, fade = false) =>
  createTransition((values) => ({ ...offset(values), ...(fade ? { opacity: [0, opacityOf(values.style)] as TransitionRange } : {}) }));
const exit = (offset: (values: TransitionValues) => TransitionRanges, fade = false) =>
  createTransition((values) => ({ ...offset(values), ...(fade ? { opacity: [opacityOf(values.style), 0] as TransitionRange } : {}) }));

const FADE_OFFSET = 25;

export const FadeIn = enter(() => ({}), true);
export const FadeInUp = enter(() => ({ translateY: [FADE_OFFSET, 0] }), true);
export const FadeInDown = enter(() => ({ translateY: [-FADE_OFFSET, 0] }), true);
export const FadeInLeft = enter(() => ({ translateX: [-FADE_OFFSET, 0] }), true);
export const FadeInRight = enter(() => ({ translateX: [FADE_OFFSET, 0] }), true);
export const FadeOut = exit(() => ({}), true);
export const FadeOutUp = exit(() => ({ translateY: [0, -FADE_OFFSET] }), true);
export const FadeOutDown = exit(() => ({ translateY: [0, FADE_OFFSET] }), true);
export const FadeOutLeft = exit(() => ({ translateX: [0, -FADE_OFFSET] }), true);
export const FadeOutRight = exit(() => ({ translateX: [0, FADE_OFFSET] }), true);

/** Slides in from off screen: from the left edge of the window, etc. */
export const SlideInLeft = enter(({ window }) => ({ translateX: [-window.width, 0] }));
export const SlideInRight = enter(({ window }) => ({ translateX: [window.width, 0] }));
export const SlideInUp = enter(({ window }) => ({ translateY: [-window.height, 0] }));
export const SlideInDown = enter(({ window }) => ({ translateY: [window.height, 0] }));
export const SlideOutLeft = exit(({ window }) => ({ translateX: [0, -window.width] }));
export const SlideOutRight = exit(({ window }) => ({ translateX: [0, window.width] }));
export const SlideOutUp = exit(({ window }) => ({ translateY: [0, -window.height] }));
export const SlideOutDown = exit(({ window }) => ({ translateY: [0, window.height] }));

export const ZoomIn = enter(() => ({ scale: [0, 1] }));
export const ZoomOut = exit(() => ({ scale: [1, 0] }));

// ---------------------------------------------------------------------------------------------
// Keyframes

/** A keyframe: style values at that point, and the easing of the segment that ends there. */
export interface KeyframeStyle {
  /** The easing from the previous keyframe to this one (default linear). */
  easing?: EasingFunction;
  /** Transforms, one key each: `translateX`, `scale`, `rotate: "45deg"`, `skewX`... */
  transform?: Readonly<Record<string, number | string>>[];
  /** Any other style key: a number, an angle, or a color. */
  [key: string]: unknown;
}

/** Keyframes by percent of the duration, 0 to 100 (`from` and `to` for 0 and 100). */
export type KeyframeDefinitions = { from?: KeyframeStyle; to?: KeyframeStyle } & { [percent: number]: KeyframeStyle };

/** A keyframe animation, for `entering` and `exiting`. Each method returns a new one. */
export interface KeyframeBuilder {
  (context: EnterContext | ExitContext): void;
  /** The whole animation's length. Default 500. */
  duration(ms: number): KeyframeBuilder;
  delay(ms: number): KeyframeBuilder;
  /** Called on JS when it ends: `finished` is false if it was cut short. */
  withCallback(callback: (finished: boolean) => void): KeyframeBuilder;
  /** Follows `value` (0 → 1) through the keyframes instead of a timing; ends at 1. */
  progress(value: UIMemo<number>): KeyframeBuilder;
}

/**
 * Keyframes, as Reanimated's `Keyframe`: `new Keyframe({ 0: { opacity: 0, transform: [{ rotate:
 * "-45deg" }] }, 60: { opacity: 1, easing: Easing.out(Easing.quad) }, 100: { transform: [{ rotate:
 * "0deg" }] } }).duration(600)`.
 *
 * Each style key moves through the keyframes it's in, and holds its last value after them. A key
 * missing at 0 starts from the node's own value (its style; 1 for opacity and scales, 0 for the
 * other transforms). Values are numbers, angles (`"45deg"`, `"1rad"`) or colors; one key keeps
 * one kind. Transforms are applied in the order they first appear.
 */
export const Keyframe = function Keyframe(definitions: KeyframeDefinitions): KeyframeBuilder {
  // Linear in time: the keyframes' own easings shape it.
  const motion: Motion = { type: "timing", duration: 500, easing: Easing.linear, spring: {}, delay: 0 };
  return keyframeBuilder(keyframeStyle(parseKeyframes(definitions)), motion);
} as unknown as new (definitions: KeyframeDefinitions) => KeyframeBuilder;

function keyframeBuilder(styleOf: TransitionStyle, motion: Motion): KeyframeBuilder {
  const run = ((context: EnterContext | ExitContext) => start(context, styleOf, motion)) as KeyframeBuilder;
  const next = (change: Partial<Motion>) => keyframeBuilder(styleOf, { ...motion, ...change });
  run.duration = (duration) => next({ duration });
  run.delay = (delay) => next({ delay });
  run.withCallback = (callback) => next({ callback });
  run.progress = (driver) => next({ driver });
  return run;
}

type KeyframeValue = { kind: "number"; value: number } | { kind: "angle"; value: number } | { kind: "color"; value: string };

/** One style key's keyframes: times (0 to 1), values, and each segment's easing (by its end). */
interface Track {
  key: string;
  transform: boolean;
  kind: KeyframeValue["kind"];
  times: number[];
  values: KeyframeValue[];
  easings: (EasingFunction | undefined)[];
}

function parseKeyframes(definitions: KeyframeDefinitions): Track[] {
  const frames: { time: number; style: KeyframeStyle }[] = [];
  for (const [name, style] of Object.entries(definitions as Record<string, KeyframeStyle>)) {
    const percent = name === "from" ? 0 : name === "to" ? 100 : Number(name);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      throw new Error(`Keyframe: "${name}" isn't a keyframe: use 0 to 100, "from" or "to".`);
    }
    frames.push({ time: percent / 100, style });
  }
  frames.sort((a, b) => a.time - b.time);
  const tracks = new Map<string, Track>();
  for (const { time, style } of frames) {
    const set = (key: string, raw: unknown, transform: boolean) => {
      const value = keyframeValue(key, raw);
      let track = tracks.get(key);
      if (!track) tracks.set(key, (track = { key, transform, kind: value.kind, times: [], values: [], easings: [] }));
      if (track.kind !== value.kind) throw new Error(`Keyframe: "${key}" mixes ${track.kind} and ${value.kind} values.`);
      track.times.push(time);
      track.values.push(value);
      track.easings.push(style.easing);
    };
    for (const [key, raw] of Object.entries(style)) {
      if (key === "easing") continue;
      if (key === "transform") {
        for (const item of (raw as KeyframeStyle["transform"]) ?? []) for (const [name, value] of Object.entries(item)) set(name, value, true);
      } else set(key, raw, false);
    }
  }
  return [...tracks.values()];
}

function keyframeValue(key: string, raw: unknown): KeyframeValue {
  if (typeof raw === "number") return { kind: "number", value: raw };
  if (typeof raw === "string") {
    const angle = /^(-?[\d.]+(?:e-?\d+)?)(deg|rad)$/.exec(raw);
    if (angle) return { kind: "angle", value: angle[2] === "rad" ? (Number(angle[1]) * 180) / Math.PI : Number(angle[1]) };
    if (parseColor(raw) !== null) return { kind: "color", value: raw };
  }
  throw new Error(`Keyframe: "${key}" has ${JSON.stringify(raw)}: use a number, an angle ("45deg") or a color.`);
}

/** A key's own value, where its keyframes don't start at 0. */
function ownValue(track: Track, style: Readonly<Record<string, unknown>>): KeyframeValue {
  if (track.transform) {
    const identity = track.key.startsWith("scale") ? 1 : 0;
    return track.kind === "angle" ? { kind: "angle", value: 0 } : { kind: "number", value: identity };
  }
  const own = style[track.key];
  if (track.kind === "color") return { kind: "color", value: typeof own === "string" && parseColor(own) !== null ? own : "transparent" };
  return { kind: track.kind, value: typeof own === "number" ? own : track.key === "opacity" ? 1 : 0 };
}

function keyframeStyle(tracks: Track[]): TransitionStyle {
  return (values, progress) => {
    const style: Record<string, unknown> = {};
    const transform: Record<string, unknown>[] = [];
    for (const track of tracks) {
      let times = track.times;
      let all = track.values;
      let easings = track.easings;
      if (times[0]! > 0) {
        times = [0, ...times];
        all = [ownValue(track, values.style), ...all];
        easings = [undefined, ...easings];
      }
      const kind = track.kind;
      const numbers = all.map((v) => (v.kind === "color" ? 0 : v.value));
      const colors = all.map((v) => (v.kind === "color" ? v.value : ""));
      const value = createUIMemo(() => {
        "worklet";
        const p = progress();
        const last = times.length - 1;
        // Before the first keyframe or after the last, its value; else the segment's eased mix.
        let i = 1;
        while (i < last && p > times[i]!) i++;
        let local = 1;
        if (last > 0) {
          const span = times[i]! - times[i - 1]!;
          local = span > 0 ? Math.min(Math.max((p - times[i - 1]!) / span, 0), 1) : 1;
          const easing = easings[i];
          if (easing) local = easing(local);
        }
        const from = last > 0 ? i - 1 : 0;
        if (kind === "color") return interpolateColor(local, [0, 1], [colors[from]!, colors[i > last ? last : i]!]);
        const at = numbers[from]! + (numbers[i > last ? last : i]! - numbers[from]!) * local;
        return kind === "angle" ? `${at}deg` : at;
      });
      if (track.transform) transform.push({ [track.key]: value });
      else style[track.key] = value;
    }
    if (transform.length > 0) style.transform = transform;
    return style;
  };
}

// ---------------------------------------------------------------------------------------------
// Shared transitions

/** 350 ms ease-in-out: shared transitions' default (`sharedTransitionStyle` changes it). */
export const SharedTransition = LinearTransition.duration(350);

interface Shared {
  name: string;
  style: LayoutTransitionConfig;
  /** Where its counterpart may be (a stack's screen, a boundary); none: anywhere. */
  scope: SharedTransitionScope | undefined;
}

/** Whether `a` and `b` may fly between each other: same group, scopes the group pairs. */
function inScope(a: Shared, b: Shared): boolean {
  if (a.scope?.group !== b.scope?.group) return false;
  return !a.scope || a.scope.group.matches(a.scope.key, b.scope?.key);
}

/**
 * `shared`'s style for a flight with `other`: between two screens, a crossfade unless the style
 * says (as the web's view transitions: the screens' views differ, a morph shows one of them).
 */
function styleWith(shared: Shared, other: Shared | undefined): LayoutTransitionConfig {
  const a = shared.scope?.key;
  const b = other?.scope?.key;
  const across = a !== undefined && b !== undefined && a !== b;
  return across && shared.style.crossfade === undefined ? { ...shared.style, crossfade: true } : shared.style;
}

const sharedOf = new WeakMap<HostNode, Shared>();
const live = new Map<string, Set<HostNode>>();
/** Nodes removed in this flush, where they were: a node mounted in the same commit flies from there. */
const departed = new Map<string, { node: HostNode; rect: Rect; shared: Shared }>();
type Rect = { x: number; y: number; width: number; height: number };

registerPropHandler("sharedTransitionStyle", (node, value) => {
  const shared = sharedOf.get(node);
  const style = nodeConfig(node, "shared", value) ?? SharedTransition.config;
  if (shared) shared.style = style;
  else pendingStyles.set(node, style);
});
const pendingStyles = new WeakMap<HostNode, LayoutTransitionConfig>();

registerPropHandler("sharedTransitionTag", (node, value) => {
  const old = sharedOf.get(node);
  if (old) {
    live.get(old.name)?.delete(node);
    sharedOf.delete(node);
  }
  if (typeof value !== "string") return;
  keepNativeView(node);
  useOverlay();
  const scope = (node.owner && runWithOwner(node.owner, () => useContext(SharedTransitionScopeContext))) || undefined;
  const shared: Shared = { name: value, style: pendingStyles.get(node) ?? SharedTransition.config, scope };
  sharedOf.set(node, shared);
  let set = live.get(value);
  if (!set) live.set(value, (set = new Set()));
  set.add(node);
  if (!node.shadow) beforeCommit(() => arrive(node, shared));
  if (!old && node.owner) runWithOwner(node.owner, () => onCleanup(() => depart(node)));
});

/**
 * Views hidden while a counterpart flies from them, by the flying view's tag. Shown again when
 * native reports the flight's end, as Reanimated does: only the flying view shows meanwhile.
 */
const hiddenFor = new Map<number, HostNode>();
let listeningOn: UIBridge | null = null;

function listenForEnds(): void {
  const bridge = getBridge();
  if (listeningOn === bridge) return;
  listeningOn = bridge;
  bridge.onSharedEnd((tag) => {
    const source = hiddenFor.get(tag);
    if (source) {
      hiddenFor.delete(tag);
      show(source);
    }
  });
}

function hide(source: HostNode, flying: HostNode): void {
  listenForEnds();
  hiddenFor.set(flying.tag, source);
  setTransitionStyle(source, { opacity: 0 });
}

/** Shows `source` again, unless another flight still hides it. */
function show(source: HostNode): void {
  for (const other of hiddenFor.values()) if (other === source) return;
  setTransitionStyle(source, null);
}

/** Before the commit that mounts `node`: it flies from its counterpart, if one is (or was just) on screen. */
function arrive(node: HostNode, shared: Shared): void {
  if (node.shadow || !node.isAttached || sharedOf.get(node) !== shared) return;
  let from: Rect | undefined;
  let source: HostNode | undefined;
  let sourceShared: Shared | undefined;
  for (const other of live.get(shared.name) ?? []) {
    const otherShared = sharedOf.get(other);
    if (other === node || !otherShared || !inScope(shared, otherShared)) continue;
    const rect = other.measureCommitted();
    if (rect && (rect.width > 0 || rect.height > 0)) {
      from = { x: rect.pageX, y: rect.pageY, width: rect.width, height: rect.height };
      source = other;
      sourceShared = otherShared;
      break;
    }
  }
  const gone = departed.get(shared.name);
  if (!from && gone && inScope(shared, gone.shared)) {
    from = gone.rect;
    sourceShared = gone.shared;
  }
  if (!from) return;
  sharedFrom(node, from, styleWith(shared, sourceShared), source ?? gone?.node);
  // The counterpart stays mounted (the screen below): hidden until this flight lands.
  if (source) hide(source, node);
}

/** `node` animates from `rect` (page coordinates) when this commit mounts. */
function sharedFrom(node: HostNode, rect: Rect, config: LayoutTransitionConfig, source?: HostNode): void {
  installTransitions();
  // The source's shadow node now: it may be gone from the node by the time `node` is created.
  const from = source?.shadow ? { node: source, shadow: source.shadow } : null;
  whenCreated(node, (shadow) => getBridge().setSharedStart(node, shadow, { ...rect, config }, from));
}

/**
 * `node` goes away (its owner is disposed, before the commit). A node mounted in the same commit
 * flies from where it was; otherwise a counterpart still on screen flies back from there.
 */
function depart(node: HostNode): void {
  const shared = sharedOf.get(node);
  if (!shared) return;
  live.get(shared.name)?.delete(node);
  sharedOf.delete(node);
  // Gone before its flight landed: the view it flew from shows again (and flies back, below).
  const source = hiddenFor.get(node.tag);
  if (source) {
    hiddenFor.delete(node.tag);
    show(source);
  }
  // A hidden source that goes: nothing to show again.
  for (const [tag, hidden] of hiddenFor) if (hidden === node) hiddenFor.delete(tag);
  const measured = node.measureCommitted();
  if (!measured || (measured.width === 0 && measured.height === 0)) return;
  const rect = { x: measured.pageX, y: measured.pageY, width: measured.width, height: measured.height };
  departed.set(shared.name, { node, rect, shared });
  beforeCommit(() => {
    // A counterpart that stays (the screen below, going back): it flies back from here, over
    // everything (lifted into the overlay where it's mounted).
    let flies = false;
    for (const other of live.get(shared.name) ?? []) {
      const otherShared = sharedOf.get(other);
      if (other.shadow && other.isAttached && otherShared && inScope(shared, otherShared)) {
        sharedFrom(other, rect, styleWith(shared, otherShared), node);
        flies = true;
      }
    }
    // This view is still drawn when an ancestor exits (a screen fading out): hidden at once, so
    // only the counterpart flying from here shows, not both.
    if (flies && node.isAttached) setTransitionStyle(node, { opacity: 0 });
  });
  afterCommit(() => {
    if (departed.get(shared.name)?.node === node) departed.delete(shared.name);
  });
}
