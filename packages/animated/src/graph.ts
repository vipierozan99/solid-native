/**
 * The UI-thread reactive graph (architecture §6): UI values, UI memos and style bindings,
 * with Solid-style dynamic tracking. It lives on the worklets UI runtime as
 * `globalThis.__solidUI`, installed by {@link installUIGraph}.
 *
 * Every function here is defined inside one worklet, so the whole engine is copied to the UI
 * runtime in one piece and its internals are ordinary functions there. It only reaches the
 * outside world through the applier, which hands prop updates to RN's AnimationBackend
 * (cpp/SolidUIModule.cpp).
 */
import type { DecayConfig, RepeatConfig, SpringConfig, TimingConfig, UIAnimation } from "./animations";
import { COLOR_PROPS, interpolateColor, parseColor, processColorUI } from "./colors";

/** What the UI graph hands native: a node and the props to apply to it, one per node. */
export type UIUpdate = [target: object, props: Record<string, unknown>];

export interface UIApplier {
  /**
   * Applies updates now, in one shadow-tree commit that's mounted at once, layout props or not
   * (docs/animated.md: Android's bookkeeping for direct view writes cost more than the commit).
   * JS's changes are delivered right after the JS commit they follow, so both mount together.
   *
   * Called on the UI runtime, which may be running on the JS thread (inside `runOnUISync`)
   * (cpp/SolidUIModule.cpp, Applier).
   */
  apply(updates: UIUpdate[]): void;
  /**
   * Empties the backend's registry for these surfaces (it keeps every node it has seen, alive or
   * not), then commits `updates`, the live bindings' current props, to put theirs back.
   */
  collect(surfaces: number[], updates: UIUpdate[]): void;
  /**
   * Starts (or updates) delivering a node's events of one type (`topScroll`, ...) to the
   * graph's `dispatchNative`; with `consume`, they don't go on to JS.
   */
  listen(target: object, type: string, consume: boolean): void;
  unlisten(target: object, type: string): void;
  /** The next event native queued for `dispatchNative`, or undefined. */
  takeEvent(): UIEventRecord | undefined;
  /** An edit to decide before it's applied (core's Android SolidEditText), or undefined. */
  takeDecide?(): { tag: number; prev: unknown; next: unknown; edit: unknown; source: string } | undefined;
  /** The decision on it: `{ text, start, end }`, or null to apply it as is. */
  setDecision?(decision: { text: string; start: number; end: number } | null): void;
  /**
   * Sets a text input's text (null: keeps it) and selection from the UI thread, on the main
   * thread now (core's SolidTextInputs), or with `deferred` at the front of the main queue,
   * after the keystroke whose change event is running. Refused if the user typed since
   * `eventCount`. 1: applied (or posted), 0: refused, -1: no such input. Without core's
   * Android library, sent as the `setTextAndSelection` command for the next mount: 1.
   * `endComposing` ends the keyboard's word in progress first.
   */
  writeText(
    target: object,
    eventCount: number,
    text: string | null,
    start: number,
    end: number,
    endComposing: boolean,
    deferred: boolean,
  ): number;
  /** `[start, end]` of a text input's composing word (the keyboard's word in progress), or null. */
  composing(target: object): [number, number] | null;
  /** Whether a write to the text input is posted or running: its selection events are the write's. */
  textBusy(target: object): boolean;
  /** Whether text inputs run their controller before an edit applies (core's Android SolidEditText). */
  readonly editsOwned?: boolean;
  /**
   * Lays the node out again at the next frame, before it's drawn: for a node whose size comes
   * from native content (a growing text input) that changed outside a commit.
   */
  relayout(target: object): void;
  /**
   * A node's layout in its surface's current tree, as RN's `measure` reports it, or null when
   * it isn't mounted. Synchronous, on the UI runtime.
   */
  measure(target: object): MeasuredLayout | null;
  /** Sends a view command (`scrollTo`, ...) from the UI thread, for the next frame. */
  command(target: object, name: string, args: unknown[]): void;
  /**
   * A layout transition's progress (0..1) changed: transitions configured with `progress: id`
   * (LayoutAnimator, `Config::progress`) follow it instead of their clock.
   */
  progress(id: number, value: number): void;
}

/** What `measure` returns: `x`, `y` relative to the parent, `pageX`, `pageY` to the surface. */
export interface MeasuredLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  pageX: number;
  pageY: number;
}

/** A UI-thread event handler: the native payload, and which node's handler it is. */
export type UIEventHandler = (payload: unknown, info: { tag: number; target: number }) => void;

/** An event for a listened-to node: `target` is the view it hit (for touches, maybe a descendant). */
export interface UIEventRecord {
  tag: number;
  target: number;
  type: string;
  payload: unknown;
}

/** What the graph reads from a target (cpp/SolidUIModule.cpp, Target). */
interface TargetInfo {
  surfaceId: number;
}

/** What the graph needs from its runtime besides native. */
export interface UIHost {
  /** Sends `toJS` values back to JS: `[id, value]` pairs, at most one per watcher. */
  notify(values: [id: number, value: unknown][]): void;
  /** Calls `callback(timestamp)` before the next frame, on the UI thread. */
  requestFrame(callback: (timestamp: number) => void): void;
}

/** How a UI value or memo crosses to the UI runtime (see index.ts). */
export interface UIRefData {
  id: number;
  /** A value's initial value. */
  init?: unknown;
  /** A memo's worklet. */
  fn?: () => unknown;
  /**
   * Set on JS when its owner is disposed: a copy that reaches the UI runtime after its `dispose`
   * op (a worklet that captured it) gets an inert reader, not a new node nothing would dispose.
   */
  disposed?: boolean;
}

/** A UI value or memo on the UI runtime: read it by calling it. Values also have `set`. */
export interface UIReader<T = unknown> {
  (): T;
  set?(value: T): void;
}

/** One change from JS, delivered after the commit it belongs with. */
export type UIOp =
  | [op: "set", reader: UIReader, value: unknown]
  | [op: "bind", tag: number, target: object, changes: Record<string, unknown>]
  | [op: "unbind", tag: number]
  | [op: "dispose", id: number]
  /**
   * A node's UI-thread handler for an event type, or null to remove it. A node may have several
   * per type, by `key` (its `on<Event>UI` prop, and helpers such as `createScrollOffset`).
   */
  | [op: "listen", tag: number, target: object, type: string, handler: UIEventHandler | null, consume: boolean, key: string]
  | [op: "watch", id: number, reader: UIReader]
  | [op: "unwatch", id: number]
  /** Like watch, but the value goes to native's layout transitions (`UIApplier.progress`), not JS. */
  | [op: "drive", id: number, reader: UIReader]
  /** Like watch, but nothing is sent: reading the memo is the point (`createUIEffect`). */
  | [op: "effect", id: number, reader: UIReader];

export interface UIGraph {
  readonly inUI: true;
  reader(ref: UIRefData): UIReader;
  /** Applies JS's changes and flushes them as one commit (they follow the JS commit). */
  receive(ops: UIOp[]): void;
  /** Runs dirty bindings and applies their updates. */
  flush(): void;
  /** Runs a node's handler for an event. */
  dispatch(event: UIEventRecord): void;
  /** Runs the handlers of the events native queued; native calls it when events arrive. */
  dispatchNative(): void;
  /** `UIApplier.writeText` for node `tag` (a text input with UI event handlers); -1 if it has none. */
  writeText(tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean): number;
  /** `UIApplier.composing` for node `tag`. */
  composing(tag: number): [number, number] | null;
  /** `UIApplier.textBusy` for node `tag`. */
  textBusy(tag: number): boolean;
  /** `UIApplier.editsOwned`. */
  editsOwned(): boolean;
  /** Lays out node `tag` (one with UI event handlers) again at the next frame; see `UIApplier.relayout`. */
  relayout(tag: number): void;
  /** `UIApplier.measure`, for worklets (`measure(ref)`). */
  measure(target: object): MeasuredLayout | null;
  /** `UIApplier.command`, for worklets (`scrollTo(ref, ...)`). */
  command(target: object, name: string, args: unknown[]): void;
  /** Bindings and memos currently alive, for tests and leak checks. */
  readonly size: { values: number; bindings: number; watchers: number; animating: number; listening: number };
}

/**
 * What a style key that leaves a binding is set to, instead of null. The backend's registry
 * keeps UI props between JS commits in a pending map that only a JS commit drains, and a null
 * merged into a pending entry deletes the key there instead of carrying the null on: the main
 * map keeps the value from before, and the next JS commit puts it back (an `entering` view
 * reset to its own style went back to its first frame, opacity 0). An explicit value merges
 * like any other. Keys with no entry still send null, and can show the same stale value.
 * docs/transitions.md, decision 11.
 */
const RESET_VALUES: Record<string, unknown> = {
  opacity: 1,
  transform: [],
  backgroundColor: 0,
  borderRadius: 0,
  borderWidth: 0,
  elevation: 0,
  shadowOpacity: 0,
  width: "auto",
  height: "auto",
  left: "auto",
  top: "auto",
  right: "auto",
  bottom: "auto",
  margin: 0,
  marginTop: 0,
  marginBottom: 0,
  marginLeft: 0,
  marginRight: 0,
  marginHorizontal: 0,
  marginVertical: 0,
  padding: 0,
  paddingTop: 0,
  paddingBottom: 0,
  paddingLeft: 0,
  paddingRight: 0,
  paddingHorizontal: 0,
  paddingVertical: 0,
};

export function installUIGraph(applier: UIApplier, host: UIHost): void {
  "worklet";
  interface Source {
    value: unknown;
    observers: Set<Computation>;
  }
  interface Computation {
    sources: Set<Source>;
  }
  interface Memo extends Source, Computation {
    kind: "memo";
    fn: () => unknown;
    stale: boolean;
  }
  interface Cell extends Source {
    kind: "value";
    animation?: Running;
    /** Disposed with its owner: writes do nothing (a callback of its last animation may still write). */
    disposed?: boolean;
  }
  interface Watcher extends Computation {
    kind: "watch";
    id: number;
    reader: UIReader;
    sent: boolean;
    last: unknown;
    /** Sends to `UIApplier.progress` (a "drive" op) instead of JS. */
    native: boolean;
    /** Sends nothing: its memo's side effects are the point (an "effect" op). */
    effect: boolean;
  }
  /** An animation running on a cell, or inside a composed one (delay, sequence, repeat). */
  interface Running {
    animation: UIAnimation<unknown>;
    from: unknown;
    /** Frame timestamp of the first step; set by it, or by the animation that runs it. */
    start?: number;
    /** Value units per second, as of the last step: a spring that replaces it starts with it. */
    velocity: number;
    /** Numbers interpolate; anything else is a color. */
    numeric: boolean;
    /** A composed animation's current part. */
    child?: Running;
    /** A sequence's current part, or the runs a repeat has finished. */
    index: number;
  }
  interface Binding extends Computation {
    kind: "binding";
    tag: number;
    target: object;
    template: Record<string, unknown>;
    removed: string[];
    /** The props last applied, nulls dropped: what the backend's registry holds for the node. */
    current: Record<string, unknown>;
  }

  const nodes = new Map<number, Cell | Memo>();
  const readers = new Map<number, UIReader>();
  const bindings = new Map<number, Binding>();
  const dirty = new Set<Binding | Watcher>();
  const watchers = new Map<number, Watcher>();
  // UI-thread event handlers, per node and event type, and the node's target.
  const handlers = new Map<
    number,
    { target: object; byType: Map<string, { consume: boolean; byKey: Map<string, UIEventHandler> }> }
  >();
  const animating = new Set<Cell>();
  let frameRequested = false;
  let current: Computation | null = null;
  let flushScheduled = false;
  // Unbound since the last collection, and their surfaces.
  let unbound = 0;
  const unboundSurfaces = new Set<number>();
  const later: (task: () => void) => void =
    typeof queueMicrotask === "function" ? queueMicrotask : (task) => task();

  function track(source: Source): void {
    if (current) {
      source.observers.add(current);
      current.sources.add(source);
    }
  }

  function untrackAll(computation: Computation): void {
    for (const source of computation.sources) source.observers.delete(computation);
    computation.sources.clear();
  }

  function run<T>(computation: Computation, fn: () => T): T {
    untrackAll(computation);
    const previous = current;
    current = computation;
    try {
      return fn();
    } finally {
      current = previous;
    }
  }

  function read(node: Cell | Memo): unknown {
    track(node);
    if (node.kind === "memo" && node.stale) {
      node.value = run(node, node.fn);
      node.stale = false;
    }
    return node.value;
  }

  function markObservers(source: Source): void {
    for (const observer of source.observers) {
      const o = observer as Memo | Binding | Watcher;
      if (o.kind === "memo") {
        if (!o.stale) {
          o.stale = true;
          markObservers(o);
        }
      } else {
        dirty.add(o);
      }
    }
  }

  /** Sets a cell: a value replaces it (and stops its animation), an animation starts. */
  function write(cell: Cell, value: unknown): void {
    if (cell.disposed) return;
    if (isAnimation(value)) {
      start(cell, value);
      return;
    }
    if (cell.animation) stop(cell, false);
    assign(cell, value);
  }

  function assign(cell: Cell, value: unknown): void {
    if (Object.is(cell.value, value)) return;
    cell.value = value;
    markObservers(cell);
  }

  function isAnimation(value: unknown): value is UIAnimation<unknown> {
    return value !== null && typeof value === "object" && "__solidAnimation" in (value as object);
  }

  // Animations: each running one steps every frame, on the UI thread, then the graph flushes.

  function start(cell: Cell, animation: UIAnimation<unknown>): void {
    const previous = cell.animation;
    const velocity = previous ? previous.velocity : 0;
    if (previous) stop(cell, false);
    cell.animation = begin(animation, cell.value, velocity);
    animating.add(cell);
    requestFrame();
  }

  function begin(animation: UIAnimation<unknown>, from: unknown, velocity: number): Running {
    return { animation, from, velocity, numeric: typeof animation.to !== "string", index: 0 };
  }

  function stop(cell: Cell, finished: boolean): void {
    const running = cell.animation;
    cell.animation = undefined;
    animating.delete(cell);
    if (!running) return;
    if (!finished) cancelParts(running);
    running.animation.callback?.(finished);
  }

  /** A cancelled composed animation's parts that hadn't ended: their callbacks get `false`. */
  function cancelParts(running: Running): void {
    const animation = running.animation;
    const child = running.child;
    if (animation.__solidAnimation === "sequence") {
      const list = (animation.config as { animations: UIAnimation<unknown>[] }).animations;
      for (let i = running.index; i < list.length; i++) {
        if (i === running.index && child) cancelParts(child);
        list[i]!.callback?.(false);
      }
    } else if (animation.__solidAnimation === "repeat") {
      if (child) cancelParts(child);
      (animation.config as RepeatConfig).animation.callback?.(false);
    } else if (child) {
      // A delay shares its animation's callback: the cell's stop calls it.
      cancelParts(child);
    }
  }

  function requestFrame(): void {
    if (frameRequested || animating.size === 0) return;
    frameRequested = true;
    host.requestFrame(onFrame);
  }

  function onFrame(timestamp: number): void {
    frameRequested = false;
    const done: [Cell, Running][] = [];
    for (const cell of animating) {
      const running = cell.animation!;
      const [value, finished] = advance(running, timestamp);
      assign(cell, value);
      if (finished) done.push([cell, running]);
    }
    flush();
    for (const [cell, running] of done) {
      // A part's callback may have replaced it already: that one runs on.
      if (cell.animation === running) stop(cell, true);
    }
    requestFrame();
  }

  /** The animation's value at the frame `timestamp`, and whether it has ended. */
  function advance(running: Running, timestamp: number): [unknown, boolean] {
    running.start ??= timestamp;
    const elapsed = timestamp - running.start;
    const animation = running.animation;
    switch (animation.__solidAnimation) {
      case "delay": {
        const { delay, animation: inner } = animation.config as { delay: number; animation: UIAnimation<unknown> };
        if (elapsed < delay) return [running.from, false];
        const child = (running.child ??= begin(inner, running.from, running.velocity));
        child.start ??= running.start + delay;
        const result = advance(child, timestamp);
        running.velocity = child.velocity;
        return result;
      }
      case "sequence": {
        const list = (animation.config as { animations: UIAnimation<unknown>[] }).animations;
        if (list.length === 0) return [running.from, true];
        let child = (running.child ??= begin(list[0]!, running.from, running.velocity));
        child.start ??= running.start;
        const [value, done] = advance(child, timestamp);
        running.velocity = child.velocity;
        if (!done) return [value, false];
        // On to the next part before calling this one back: a callback that cancels the
        // sequence cancels what's left, not the part that just ended.
        const ended = child.animation;
        running.index++;
        if (running.index >= list.length) {
          running.child = undefined;
        } else {
          // The next part starts from here, at this frame.
          child = running.child = begin(list[running.index]!, value, child.velocity);
          child.start = timestamp;
        }
        ended.callback?.(true);
        return [value, running.index >= list.length];
      }
      case "repeat": {
        const { animation: inner, count, reverse } = animation.config as RepeatConfig;
        let child = (running.child ??= begin(inner, running.from, running.velocity));
        child.start ??= running.start;
        const [value, done] = advance(child, timestamp);
        running.velocity = child.velocity;
        if (!done) return [value, false];
        inner.callback?.(true);
        running.index++;
        if (count > 0 && running.index >= count) {
          running.child = undefined;
          return [value, true];
        }
        // Again from the start (shown from the next frame), or back to it.
        const back = reverse && running.index % 2 === 1;
        child = running.child = reverse
          ? begin(back ? retarget(inner, running.from) : inner, value, child.velocity)
          : begin(inner, running.from, 0);
        child.start = timestamp;
        return [value, false];
      }
      case "decay":
        return decay(running, animation.config as DecayConfig, elapsed);
    }
    const to = animation.to;
    let progress: number;
    let finished: boolean;
    if (animation.__solidAnimation === "timing") {
      const config = animation.config as TimingConfig;
      const duration = config.duration ?? 300;
      const linear = duration <= 0 ? 1 : Math.min(1, elapsed / duration);
      const easing = config.easing ?? ((t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)));
      progress = linear === 1 ? 1 : easing(linear);
      finished = linear === 1;
      running.velocity = 0;
    } else {
      [progress, finished] = spring(running, animation.config as SpringConfig, elapsed / 1000);
    }
    if (running.numeric) {
      const from = typeof running.from === "number" ? running.from : (to as number);
      return [finished ? to : from + ((to as number) - from) * progress, finished];
    }
    if (finished) return [to, true];
    const from = parseColor(running.from) === null ? to : running.from;
    return [interpolateColor(progress, [0, 1], [from as string, to as string]), false];
  }

  /** The same animation going to `to` instead (for a reversed repeat). */
  function retarget(animation: UIAnimation<unknown>, to: unknown): UIAnimation<unknown> {
    const kind = animation.__solidAnimation;
    if (kind === "timing" || kind === "spring") return { ...animation, to };
    if (kind === "delay") {
      const config = animation.config as { delay: number; animation: UIAnimation<unknown> };
      return { ...animation, to, config: { delay: config.delay, animation: retarget(config.animation, to) } };
    }
    return animation;
  }

  /**
   * A fling's position `elapsed` ms in, in closed form: the velocity keeps `deceleration` of
   * itself per ms, so it travels `v0 · d (1 − dᵗ) / (1 − d)` (v0 per ms). Ends when slower than
   * the threshold, or at a clamp bound.
   */
  function decay(running: Running, config: DecayConfig, elapsed: number): [number, boolean] {
    const from = typeof running.from === "number" ? running.from : 0;
    const d = config.deceleration ?? 0.998;
    const v0 = config.velocity ?? running.velocity;
    const kept = Math.pow(d, elapsed);
    let value = from + (v0 / 1000) * ((d * (1 - kept)) / (1 - d));
    running.velocity = v0 * kept;
    let finished = Math.abs(running.velocity) < (config.restSpeedThreshold ?? 1);
    const clamp = config.clamp;
    // Only a bound it's moving towards: a fling may start at one, going inwards.
    if (clamp && ((v0 < 0 && value <= clamp[0]) || (v0 > 0 && value >= clamp[1]))) {
      value = Math.min(clamp[1], Math.max(clamp[0], value));
      finished = true;
    }
    if (finished) running.velocity = 0;
    return [value, finished];
  }

  /**
   * A damped spring, solved in closed form for the time `t` (s) since its start: progress from
   * 0 to 1 (it overshoots), and whether it has come to rest. Progress units are the distance
   * travelled (`span`), so the velocity and thresholds, in value units, are divided by it.
   */
  function spring(running: Running, config: SpringConfig, t: number): [number, boolean] {
    const mass = config.mass ?? 1;
    const stiffness = config.stiffness ?? 100;
    const damping = config.damping ?? 10;
    const from = running.from;
    const to = running.animation.to;
    const span = running.numeric && typeof from === "number" ? (to as number) - from : 1;
    if (span === 0) {
      running.velocity = 0;
      return [1, true];
    }
    const v0 = (config.velocity ?? running.velocity) / span;
    const omega = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    // Displacement from the target, in progress units: d(0) = -1, d'(0) = v0.
    const displacement = (time: number): number => {
      if (zeta < 1) {
        const omega1 = omega * Math.sqrt(1 - zeta * zeta);
        return Math.exp(-zeta * omega * time) * (-Math.cos(omega1 * time) + ((v0 - zeta * omega) / omega1) * Math.sin(omega1 * time));
      }
      if (zeta === 1) return Math.exp(-omega * time) * (-1 + (v0 - omega) * time);
      const root = Math.sqrt(zeta * zeta - 1);
      const r1 = -omega * (zeta - root);
      const r2 = -omega * (zeta + root);
      const c2 = (v0 + r1) / (r2 - r1);
      return (-1 - c2) * Math.exp(r1 * time) + c2 * Math.exp(r2 * time);
    };
    const d = displacement(t);
    const velocity = (displacement(t + 0.001) - d) / 0.001;
    running.velocity = velocity * span;
    const scale = Math.abs(span);
    const atRest =
      Math.abs(d) * scale < (config.restDisplacementThreshold ?? 0.01) &&
      Math.abs(velocity) * scale < (config.restSpeedThreshold ?? 2);
    const overshot = config.overshootClamping === true && d >= 0;
    return [1 + d, atRest || overshot];
  }

  function evaluate(value: unknown): unknown {
    if (typeof value === "function") return (value as () => unknown)();
    if (Array.isArray(value)) return value.map(evaluate);
    if (value !== null && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const key in value) out[key] = evaluate((value as Record<string, unknown>)[key]);
      return out;
    }
    return value;
  }

  function runBinding(binding: Binding, updates: UIUpdate[]): void {
    const props = run(binding, () => evaluate(binding.template) as Record<string, unknown>);
    // Colors from UI values arrive as CSS strings; static ones were converted on JS.
    for (const key in props) {
      if (COLOR_PROPS[key] === true && typeof props[key] === "string") props[key] = processColorUI(props[key]);
    }
    for (const key of binding.removed) props[key] = RESET_VALUES[key] ?? null;
    binding.removed = [];
    for (const key in props) {
      if (props[key] === null) delete binding.current[key];
      else binding.current[key] = props[key];
    }
    // Unless nothing changed.
    for (const _ in props) {
      updates.push([binding.target, props]);
      return;
    }
  }

  function runWatcher(watcher: Watcher, out: [number, unknown][]): void {
    const value = run(watcher, () => watcher.reader());
    if (watcher.effect) return;
    if (watcher.sent && Object.is(value, watcher.last)) return;
    watcher.sent = true;
    watcher.last = value;
    if (watcher.native) applier.progress(watcher.id, value as number);
    else out.push([watcher.id, value]);
  }

  function flush(): void {
    flushScheduled = false;
    if (dirty.size === 0) return;
    const updates: UIUpdate[] = [];
    const values: [number, unknown][] = [];
    for (const item of dirty) {
      if (item.kind === "binding") runBinding(item, updates);
      else runWatcher(item, values);
    }
    dirty.clear();
    if (updates.length > 0) applier.apply(updates);
    if (values.length > 0) host.notify(values);
  }

  function scheduleFlush(): void {
    if (flushScheduled || dirty.size === 0) return;
    flushScheduled = true;
    later(() => flush());
  }

  function reader(ref: UIRefData): UIReader {
    const existing = readers.get(ref.id);
    if (existing) return existing;
    if (ref.disposed) {
      const inert: UIReader = () => ref.init;
      if (!ref.fn) inert.set = () => {};
      return inert;
    }
    let node: Cell | Memo;
    if (ref.fn) {
      node = { kind: "memo", fn: ref.fn, value: undefined, stale: true, sources: new Set(), observers: new Set() };
    } else {
      node = { kind: "value", value: ref.init, observers: new Set() };
    }
    nodes.set(ref.id, node);
    const result: UIReader = () => read(node);
    if (node.kind === "value") {
      const cell = node;
      result.set = (value) => {
        write(cell, value);
        scheduleFlush();
      };
    }
    (result as { __node?: unknown }).__node = node;
    readers.set(ref.id, result);
    return result;
  }

  function bind(tag: number, target: object, changes: Record<string, unknown>): void {
    let binding = bindings.get(tag);
    if (!binding) {
      binding = { kind: "binding", tag, target, template: {}, removed: [], current: {}, sources: new Set() };
      bindings.set(tag, binding);
    }
    binding.target = target;
    for (const key in changes) {
      const value = changes[key];
      if (value === null || value === undefined) {
        delete binding.template[key];
        binding.removed.push(key);
      } else {
        binding.template[key] = value;
      }
    }
    dirty.add(binding);
  }

  function listen(
    tag: number,
    target: object,
    type: string,
    handler: UIEventHandler | null,
    consume: boolean,
    key: string,
  ): void {
    let entry = handlers.get(tag);
    if (handler) {
      if (!entry) handlers.set(tag, (entry = { target, byType: new Map() }));
      let forType = entry.byType.get(type);
      if (!forType) entry.byType.set(type, (forType = { consume: !consume, byKey: new Map() }));
      if (forType.consume !== consume) applier.listen(target, type, consume);
      forType.consume = consume;
      forType.byKey.set(key, handler);
      return;
    }
    const forType = entry?.byType.get(type);
    if (!entry || !forType || !forType.byKey.delete(key)) return;
    if (forType.byKey.size > 0) return;
    entry.byType.delete(type);
    applier.unlisten(entry.target, type);
    if (entry.byType.size === 0) handlers.delete(tag);
  }

  function dispatch(event: UIEventRecord): void {
    const forType = handlers.get(event.tag)?.byType.get(event.type);
    if (!forType) return;
    for (const handler of forType.byKey.values()) handler(event.payload, { tag: event.tag, target: event.target });
  }

  function dispatchNative(): void {
    for (let event = applier.takeEvent(); event !== undefined; event = applier.takeEvent()) dispatch(event);
    // An edit before it's applied: the input's controller decides (core's __solidDecide).
    const request = applier.takeDecide?.();
    if (request !== undefined) {
      const decide = (globalThis as unknown as { __solidDecide?: (...args: unknown[]) => { text: string; start: number; end: number } | null }).__solidDecide;
      applier.setDecision?.(decide ? decide(request.tag, request.prev, request.next, request.edit, request.source) : null);
    }
  }

  function writeText(tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean): number {
    const entry = handlers.get(tag);
    return entry ? applier.writeText(entry.target, eventCount, text, start, end, endComposing, deferred) : -1;
  }

  function composing(tag: number): [number, number] | null {
    const entry = handlers.get(tag);
    return entry ? applier.composing(entry.target) : null;
  }

  function editsOwned(): boolean {
    return applier.editsOwned === true;
  }

  function textBusy(tag: number): boolean {
    const entry = handlers.get(tag);
    return entry ? applier.textBusy(entry.target) : false;
  }

  function relayout(tag: number): void {
    const entry = handlers.get(tag);
    if (entry) applier.relayout(entry.target);
  }

  function unbind(tag: number): void {
    const listening = handlers.get(tag);
    if (listening) {
      for (const type of listening.byType.keys()) applier.unlisten(listening.target, type);
      handlers.delete(tag);
    }
    const binding = bindings.get(tag);
    if (!binding) return;
    untrackAll(binding);
    dirty.delete(binding);
    bindings.delete(tag);
    // Null every key so the backend's registry forgets them (its merge patch drops nulls).
    // Through a commit: the node has left the tree, so there's no view to write to, and the
    // commit leaves the tree as it is.
    const props: Record<string, unknown> = {};
    for (const key in binding.template) props[key] = null;
    for (const key of binding.removed) props[key] = null;
    applier.apply([[binding.target, props]]);
    unbound++;
    unboundSurfaces.add((binding.target as TargetInfo).surfaceId);
  }

  /**
   * The backend's registry never forgets a node: unbinding nulls its props, but the node's
   * family and snapshot stay until the surface stops. Once more nodes have been unbound than
   * are bound, empty the registry of their surfaces and put the live bindings' props back.
   * Runs from `receive`, on the JS thread inside `runOnUISync`: no JS commit can run between
   * the two, and the UI runtime is ours.
   */
  function collectIfNeeded(): void {
    if (unbound <= Math.max(32, bindings.size)) return;
    const updates: UIUpdate[] = [];
    for (const binding of bindings.values()) {
      if (!unboundSurfaces.has((binding.target as TargetInfo).surfaceId)) continue;
      let any = false;
      for (const _ in binding.current) {
        any = true;
        break;
      }
      if (any) updates.push([binding.target, { ...binding.current }]);
    }
    applier.collect([...unboundSurfaces], updates);
    unbound = 0;
    unboundSurfaces.clear();
  }

  function watch(id: number, reader: UIReader, native = false, effect = false): void {
    const watcher: Watcher = { kind: "watch", id, reader, sent: false, last: undefined, sources: new Set(), native, effect };
    watchers.set(id, watcher);
    dirty.add(watcher);
  }

  function unwatch(id: number): void {
    const watcher = watchers.get(id);
    if (!watcher) return;
    untrackAll(watcher);
    dirty.delete(watcher);
    watchers.delete(id);
  }

  function dispose(id: number): void {
    const node = nodes.get(id);
    if (!node) return;
    nodes.delete(id);
    readers.delete(id);
    if (node.kind === "memo") untrackAll(node);
    else {
      // Before its animation's callback runs, which may set it again (a loop).
      node.disposed = true;
      if (node.animation) stop(node, false);
    }
  }

  function receive(ops: UIOp[]): void {
    for (const op of ops) {
      if (op[0] === "set") {
        const node = (op[1] as { __node?: Cell }).__node;
        if (node && node.kind === "value") write(node, op[2]);
      } else if (op[0] === "bind") {
        bind(op[1], op[2], op[3]);
      } else if (op[0] === "unbind") {
        unbind(op[1]);
      } else if (op[0] === "listen") {
        listen(op[1], op[2], op[3], op[4], op[5], op[6]);
      } else if (op[0] === "watch") {
        watch(op[1], op[2]);
      } else if (op[0] === "drive") {
        watch(op[1], op[2], true);
      } else if (op[0] === "effect") {
        watch(op[1], op[2], false, true);
      } else if (op[0] === "unwatch") {
        unwatch(op[1]);
      } else {
        dispose(op[1]);
      }
    }
    flush();
    collectIfNeeded();
  }

  const graph: UIGraph = {
    inUI: true,
    reader,
    receive,
    flush,
    dispatch,
    // Native runs it on the UI runtime when events arrive; a handler's sets flush when the
    // runtime drains its microtasks, right after.
    dispatchNative,
    writeText,
    composing,
    textBusy,
    editsOwned,
    relayout,
    measure: (target) => applier.measure(target),
    command: (target, name, args) => applier.command(target, name, args),
    get size() {
      return {
        values: nodes.size,
        bindings: bindings.size,
        watchers: watchers.size,
        animating: animating.size,
        listening: handlers.size,
      };
    },
  };
  (globalThis as { __solidUI?: UIGraph }).__solidUI = graph;
}
