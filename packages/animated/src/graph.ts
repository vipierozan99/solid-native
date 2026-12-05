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

/**
 * What the UI graph hands native: a node and props to apply, either all layout props (`layout`)
 * or none. A node whose changes include both gets one update of each.
 */
export type UIUpdate = [target: object, props: Record<string, unknown>, layout: boolean];

export interface UIApplier {
  /**
   * Applies updates now: layout props are committed to the shadow tree, the rest written
   * straight to the views. With `commit` set (JS's changes, which follow a JS commit), the JS
   * commit is mounted first, in the same call, so everything lands in one frame.
   *
   * Called on the UI runtime, which may be running on the JS thread (inside `runOnUISync`).
   * Views can only be written from the main thread, so there the native side sends non-layout
   * props through the commit too, or, for props Android has pinned to a direct write, defers
   * them to the next frame (cpp/SolidUIModule.cpp, Applier).
   */
  apply(updates: UIUpdate[], commit: boolean): void;
  /**
   * Empties the backend's registry for these surfaces (it keeps every node it has seen, alive or
   * not), then commits `updates`, the live bindings' current props, to put theirs back.
   */
  collect(surfaces: number[], updates: UIUpdate[]): void;
}

/** What the graph reads from a target (cpp/SolidUIModule.cpp, Target). */
interface TargetInfo {
  surfaceId: number;
}

/** How a UI value or memo crosses to the UI runtime (see index.ts). */
export interface UIRefData {
  id: number;
  /** A value's initial value. */
  init?: unknown;
  /** A memo's worklet. */
  fn?: () => unknown;
}

/** A UI value or memo on the UI runtime: read it by calling it. Values also have `set`. */
export interface UIReader<T = unknown> {
  (): T;
  set?(value: T): void;
}

/** One change from JS, delivered after the commit it belongs with. */
export type UIOp =
  | [op: "set", reader: UIReader, value: unknown]
  | [op: "bind", tag: number, target: object, changes: Record<string, unknown>, layoutKeys: string[]]
  | [op: "unbind", tag: number]
  | [op: "dispose", id: number];

export interface UIGraph {
  readonly inUI: true;
  reader(ref: UIRefData): UIReader;
  /** Applies JS's changes and flushes them as one commit (they follow the JS commit). */
  receive(ops: UIOp[]): void;
  /** Runs dirty bindings and applies their updates. */
  flush(commit: boolean): void;
  /** Bindings and memos currently alive, for tests and leak checks. */
  readonly size: { values: number; bindings: number };
}

export function installUIGraph(applier: UIApplier): void {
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
  }
  interface Binding extends Computation {
    kind: "binding";
    tag: number;
    target: object;
    template: Record<string, unknown>;
    removed: string[];
    layoutKeys: Set<string>;
    /** The props last applied, nulls dropped: what the backend's registry holds for the node. */
    current: Record<string, unknown>;
  }

  const nodes = new Map<number, Cell | Memo>();
  const readers = new Map<number, UIReader>();
  const bindings = new Map<number, Binding>();
  const dirty = new Set<Binding>();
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
      const o = observer as Memo | Binding;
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

  function write(cell: Cell, value: unknown): void {
    if (Object.is(cell.value, value)) return;
    cell.value = value;
    markObservers(cell);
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
    for (const key of binding.removed) props[key] = null;
    binding.removed = [];
    for (const key in props) {
      if (props[key] === null) delete binding.current[key];
      else binding.current[key] = props[key];
    }
    let layoutProps: Record<string, unknown> | undefined;
    let otherProps: Record<string, unknown> | undefined;
    for (const key in props) {
      if (binding.layoutKeys.has(key)) (layoutProps ??= {})[key] = props[key];
      else (otherProps ??= {})[key] = props[key];
    }
    if (layoutProps) updates.push([binding.target, layoutProps, true]);
    if (otherProps) updates.push([binding.target, otherProps, false]);
  }

  function flush(commit: boolean): void {
    flushScheduled = false;
    if (dirty.size === 0) return;
    const updates: UIUpdate[] = [];
    for (const binding of dirty) runBinding(binding, updates);
    dirty.clear();
    if (updates.length > 0) applier.apply(updates, commit);
  }

  function scheduleFlush(): void {
    if (flushScheduled || dirty.size === 0) return;
    flushScheduled = true;
    later(() => flush(false));
  }

  function reader(ref: UIRefData): UIReader {
    const existing = readers.get(ref.id);
    if (existing) return existing;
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

  function bind(tag: number, target: object, changes: Record<string, unknown>, layoutKeys: string[]): void {
    let binding = bindings.get(tag);
    if (!binding) {
      binding = { kind: "binding", tag, target, template: {}, removed: [], layoutKeys: new Set(), current: {}, sources: new Set() };
      bindings.set(tag, binding);
    }
    binding.target = target;
    for (const key of layoutKeys) binding.layoutKeys.add(key);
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

  function unbind(tag: number): void {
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
    applier.apply([[binding.target, props, true]], false);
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
      if (any) updates.push([binding.target, { ...binding.current }, true]);
    }
    applier.collect([...unboundSurfaces], updates);
    unbound = 0;
    unboundSurfaces.clear();
  }

  function dispose(id: number): void {
    const node = nodes.get(id);
    if (!node) return;
    if (node.kind === "memo") untrackAll(node);
    nodes.delete(id);
    readers.delete(id);
  }

  function receive(ops: UIOp[]): void {
    for (const op of ops) {
      if (op[0] === "set") {
        const node = (op[1] as { __node?: Cell }).__node;
        if (node && node.kind === "value") write(node, op[2]);
      } else if (op[0] === "bind") {
        bind(op[1], op[2], op[3], op[4]);
      } else if (op[0] === "unbind") {
        unbind(op[1]);
      } else {
        dispose(op[1]);
      }
    }
    flush(true);
    collectIfNeeded();
  }

  const graph: UIGraph = {
    inUI: true,
    reader,
    receive,
    flush,
    get size() {
      return { values: nodes.size, bindings: bindings.size };
    },
  };
  (globalThis as { __solidUI?: UIGraph }).__solidUI = graph;
}
