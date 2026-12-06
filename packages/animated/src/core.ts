import { afterCommit, evaluatingModule, setUIPropsHandler, uiEventType, type HostNode } from "@solid-native/renderer";
import { createRenderEffect, createSignal, getOwner, onCleanup, runWithOwner, untrack, type Accessor } from "solid-js";
import type { UIAnimation } from "./animations";
import type { UIGraph, UIOp, UIRefData } from "./graph";
import { LAYOUT_PROPS } from "./layout-props";

/**
 * A value that lives on the UI thread (architecture §6, §10). Read it by calling it, inside
 * worklets on the UI runtime, where reads are tracked like signals. JS can't read it.
 */
export interface UIValue<T> {
  (): T;
  /**
   * On the UI runtime: sets it now, and what depends on it updates this frame. From JS: sets
   * it with the next commit, so the change mounts together with that commit's. An animation
   * (`withTiming`, `withSpring`, `withDelay`) starts from the current value; any `set`
   * cancels a running one.
   */
  set(value: T | UIAnimation<T>): void;
}

/** A derivation on the UI thread; read it by calling it, inside worklets. */
export type UIMemo<T> = () => T;

/**
 * How UI values reach the UI runtime and native. `native.ts` provides the real one (worklets
 * and the SolidUI C++ module); tests install one that runs the graph in the same runtime.
 */
export interface UIBridge {
  /** Makes `handle` cross to the UI runtime as the graph's reader for `data`. */
  register(handle: object, data: UIRefData): void;
  /** Runs `ops` on the UI runtime and waits for them: the JS thread blocks meanwhile. */
  deliver(ops: UIOp[]): void;
  /** The native handle the UI runtime updates a committed node through. */
  target(node: HostNode): object;
  /**
   * The graph to read a handle from, when one is called. In the app, never: worklets reach the
   * UI runtime with handles already swapped for the graph's readers.
   */
  uiGraph(): UIGraph | undefined;
  /** Whether code runs on the UI runtime now, so `set` applies at once. In the app, never. */
  onUIThread(): boolean;
  /** Makes native's layout transitions animator (cpp/LayoutAnimator.cpp). */
  installTransitions(): void;
  /**
   * `node`'s layout transition config, or null: native keeps it by the node's ShadowNodeFamily
   * (`shadow`, any of its ShadowNodes). Called before the commit it's for.
   */
  setTransition(node: HostNode, shadow: object, config: object | null): void;
  /** Where `node` starts a shared transition from (`{x, y, width, height, config}`): taken once. */
  /** `source`: the counterpart `node` flies from (a morph starts from its props), with its shadow node. */
  setSharedStart(node: HostNode, shadow: object, start: object, source: { node: HostNode; shadow: object } | null): void;
  /** Calls `listener` with a view's tag when its shared transition ends (it landed, or went). */
  onSharedEnd(listener: (tag: number) => void): void;
  /**
   * Whether `fn` was compiled into a worklet. Only the app's bridge knows; elsewhere every
   * function runs where it's called.
   */
  isWorklet?(fn: unknown): boolean;
}


/**
 * A clear error for a plain function where a worklet must go. Serialized for the UI runtime, a
 * plain function crashes the app with no message (a segfault in Hermes). In release builds too:
 * the check reads one property, and these calls aren't per frame.
 */
export function assertWorklet(fn: unknown, where: string): void {
  if (!bridge?.isWorklet || bridge.isWorklet(fn)) return;
  throw new Error(
    `@solid-native/animated: ${where} takes a worklet. Make "worklet" the function's first statement, or pass it where ` +
      `the Babel plugin (@solid-native/animated/babel) sees it: straight to createUIMemo or an on<Event>UI prop, as a ` +
      `literal or the name of a function declared in the same file, with createUIMemo imported from "@solid-native/animated".`,
  );
}

export function setUIBridge(next: UIBridge): void {
  bridge = next;
  setUIPropsHandler(handler);
}

export function createUIValue<T>(initial: T): UIValue<T> {
  const data: UIRefData = { id: ++nextId, init: initial };
  const handle = makeHandle<T>(data);
  handle.set = (value: T | UIAnimation<T>) => {
    const graph = getBridge().onUIThread() ? getBridge().uiGraph() : undefined;
    if (graph) graph.reader(data).set!(value);
    else queue(["set", handle as never, value]);
  };
  disposeWithOwner(data.id, "createUIValue");
  return handle;
}

/**
 * A derivation on the UI thread. `fn` must be a worklet; it runs there and is tracked
 * dynamically: what it read last time is what it depends on.
 */
export function createUIMemo<T>(fn: () => T): UIMemo<T> {
  assertWorklet(fn, "createUIMemo");
  const data: UIRefData = { id: ++nextId, fn };
  const handle = makeHandle<T>(data);
  disposeWithOwner(data.id, "createUIMemo");
  return handle;
}

/**
 * A JS value mirrored to the UI thread. Each change reaches the UI thread with the commit of
 * the task that made it, so UI values derived from it mount in the same frame as that task's
 * JS changes (architecture §9.1).
 */
export function toUI<T>(fn: () => T): UIMemo<T> {
  const value = createUIValue<T>(untrack(fn));
  createRenderEffect(fn, (next) => value.set(next));
  return value;
}

/**
 * A UI value or memo mirrored to JS, as a signal. Values come back asynchronously, through a
 * JS task: in the app, the first arrives after the commit that binds the watcher, and later
 * ones at most one per UI flush (so a frame, while animating). Until the first, it's
 * `initial`.
 */
export function toJS<T>(source: UIMemo<T>, initial?: T): Accessor<T | undefined> {
  // Boxed: T may be a function, which signals would take as a computation or an updater.
  const [box, setBox] = createSignal<{ value: T | undefined }>({ value: initial });
  const id = ++nextId;
  sinks.set(id, (next) => setBox({ value: next as T }));
  queue(["watch", id, source as never]);
  if (getOwner()) {
    onCleanup(() => {
      sinks.delete(id);
      queue(["unwatch", id]);
    });
  }
  return () => box().value;
}

/**
 * Calls `fn` on JS with each new value of a UI value or memo, like `toJS` but without a
 * signal. Stops with the current owner, or when the returned function is called.
 */
export function watchUI<T>(source: UIMemo<T>, fn: (value: T) => void): () => void {
  const id = ++nextId;
  sinks.set(id, (next) => fn(next as T));
  queue(["watch", id, source as never]);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    sinks.delete(id);
    queue(["unwatch", id]);
  };
  if (getOwner()) onCleanup(stop);
  return stop;
}

/**
 * Sends `source`'s values to native's layout transitions as progress `id`, from the UI thread,
 * until `stop` or the owner's disposal. Transitions configured with `progress: id`
 * follow it.
 */
export function driveNative(source: UIMemo<number>): { id: number; stop(): void } {
  const id = ++nextId;
  queue(["drive", id, source as never]);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    queue(["unwatch", id]);
  };
  if (getOwner()) onCleanup(stop);
  return { id, stop };
}

/** Where the UI graph's `toJS` values land on JS (`UIHost.notify`, through the bridge). */
export function receiveFromUI(values: [id: number, value: unknown][]): void {
  // A watcher disposed meanwhile has no sink any more.
  for (const [id, value] of values) sinks.get(id)?.(value);
}

function makeHandle<T>(data: UIRefData): UIValue<T> {
  const handle = (() => {
    const graph = getBridge().uiGraph();
    if (graph) return graph.reader(data)();
    throw new Error("UI values can only be read inside worklets on the UI runtime.");
  }) as UIValue<T>;
  handles.add(handle);
  getBridge().register(handle, data);
  return handle;
}

declare const __DEV__: boolean | undefined;
let warnedUnowned = false;

/**
 * UI values live on the UI thread until disposed, with their owner. Created with no owner, one
 * is kept until the app exits: right at a module's top level (the app's own global values), a
 * leak anywhere else (after an `await`, in a handler or a timer). Dev warns once for those.
 */
function disposeWithOwner(id: number, what: string): void {
  if (getOwner()) {
    onCleanup(() => queue(["dispose", id]));
    return;
  }
  if (warnedUnowned || evaluatingModule() || typeof __DEV__ === "undefined" || !__DEV__) return;
  warnedUnowned = true;
  console.warn(
    `@solid-native/animated: ${what} was called with no owner (after an await, or in an event handler or timer), so ` +
      `the value is never disposed and stays on the UI thread. Create it while the component is created, or inside ` +
      `createRoot. At a module's top level it's fine: it lives with the app. (Warned once.)`,
  );
}

export function getBridge(): UIBridge {
  if (!bridge) throw new Error("@solid-native/animated: no UI bridge (import the package's entry point).");
  return bridge;
}

// JS's changes for the UI thread, delivered right after the commit of the task that made them.
const pending: (UIOp | PendingBind)[] = [];
/** `deliver` runs after the next commit... */
let deliveryScheduled = false;
/** ...and that commit has been asked for. */
let commitRequested = false;
const noop = () => {};

interface PendingBind {
  node: HostNode;
  changes: Record<string, unknown>;
  layoutKeys: string[];
  /** Instead of style changes: a UI-thread event handler (`on<Event>UI`), or null to remove it. */
  event?: { type: string; handler: unknown; consume: boolean };
}

function queue(op: UIOp | PendingBind): void {
  pending.push(op);
  if (!deliveryScheduled) {
    deliveryScheduled = commitRequested = true;
    afterCommit(deliver);
  } else if (!commitRequested) {
    commitRequested = true;
    afterCommit(noop);
  }
}

function deliver(): void {
  deliveryScheduled = commitRequested = false;
  const ops: UIOp[] = [];
  const waiting: PendingBind[] = [];
  for (const op of pending.splice(0)) {
    if (Array.isArray(op)) ops.push(op);
    // A node that hasn't been committed yet has no native side to bind; it will next commit.
    else if (op.node.shadow && op.event) {
      ops.push(["listen", op.node.tag, getBridge().target(op.node), op.event.type, op.event.handler as never, op.event.consume]);
    } else if (op.node.shadow) ops.push(["bind", op.node.tag, getBridge().target(op.node), op.changes, op.layoutKeys]);
    else waiting.push(op);
  }
  if (ops.length > 0) getBridge().deliver(ops);
  // A node that isn't in the committed tree yet: its insertion asks for the commit that mounts
  // it. Asking for one here would ask again after every commit for a node that never mounts
  // (removed in the task that made it, or under a root whose render threw): an endless loop
  // of commits in microtasks, with the JS thread stuck in it.
  if (waiting.length > 0) {
    pending.push(...waiting);
    if (!deliveryScheduled) {
      deliveryScheduled = true;
      afterCommit(deliver, false);
    }
  }
}

const handler = {
  isUIValue,
  update(node: HostNode, changes: Record<string, unknown>): void {
    const layoutKeys = Object.keys(changes).filter((key) => LAYOUT_PROPS.has(key));
    queue({ node, changes, layoutKeys });
    unbindWithOwner(node);
  },
  event(node: HostNode, name: string, handler: unknown): void {
    if (handler !== null && typeof handler !== "function") {
      throw new Error(`${name} takes a worklet, got ${typeof handler}.`);
    }
    if (handler !== null) assertWorklet(handler, name);
    uiEventHandlers(node).set(name, handler);
    queueListen(node, name);
    unbindWithOwner(node);
  },
  jsHandlerChanged(node: HostNode, name: string): void {
    if (uiEventHandlers(node).get(name)) queueListen(node, name);
  },
};

/**
 * Listens for a node's UI handler `name` (`onScrollUI`), or stops. Without a JS handler for the
 * same event (`onScroll`), native keeps the event from JS, so JS doesn't wake for every
 * scroll; touches always go on, for `onTouch*` handlers in JS.
 */
function queueListen(node: HostNode, name: string): void {
  const handler = uiEventHandlers(node).get(name) ?? null;
  const type = uiEventType(name)!;
  const consume = !type.startsWith("topTouch") && typeof node.handlers[name.slice(0, -2)] !== "function";
  queue({ node, changes: {}, layoutKeys: [], event: { type, handler, consume } });
}

function uiEventHandlers(node: HostNode): Map<string, unknown> {
  let map = eventHandlers.get(node);
  if (!map) eventHandlers.set(node, (map = new Map()));
  return map;
}

function unbindWithOwner(node: HostNode): void {
  if (boundNodes.has(node)) return;
  boundNodes.add(node);
  if (node.owner) runWithOwner(node.owner, () => onCleanup(() => unbind(node)));
}

function unbind(node: HostNode): void {
  boundNodes.delete(node);
  // Binds still waiting for the node's first commit: it won't have one now.
  for (let i = pending.length - 1; i >= 0; i--) {
    const op = pending[i]!;
    if (!Array.isArray(op) && op.node === node) pending.splice(i, 1);
  }
  queue(["unbind", node.tag]);
}

function isUIValue(value: unknown): boolean {
  if (typeof value === "function") return handles.has(value as UIValue<unknown>);
  if (Array.isArray(value)) return value.some(isUIValue);
  if (value !== null && typeof value === "object") {
    for (const key in value) if (isUIValue((value as Record<string, unknown>)[key])) return true;
  }
  return false;
}

let bridge: UIBridge | undefined;
let nextId = 0;
const handles = new WeakSet<UIValue<unknown>>();
const boundNodes = new WeakSet<HostNode>();
const sinks = new Map<number, (value: unknown) => void>();
const eventHandlers = new WeakMap<HostNode, Map<string, unknown>>();
