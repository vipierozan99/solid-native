import { afterCommit, cleanupWithOwner as ownerCleanup, setUIPropsHandler, uiEventType, type HostNode } from "@vipierozan99/solid-native-renderer";
import { createRenderEffect, createSignal, getOwner, isDisposed, onCleanup, runWithOwner, untrack, type Accessor } from "solid-js";
import type { UIAnimation } from "./animations";
import type { UIGraph, UIOp, UIRefData } from "./graph";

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
 * A host node for worklets (Reanimated's `useAnimatedRef`): pass it as a component's `ref`, then
 * `measure(ref)` and `scrollTo(ref, ...)` in worklets reach that node's view on the UI thread.
 * Inside worklets, reading it is tracked: it changes when the node mounts and unmounts.
 */
export interface UIRef {
  /** Solid's ref callback: attaches the ref to `node`. */
  (node: HostNode): void;
  /** The host node it's attached to, on JS. */
  readonly node: HostNode | null;
}

/** What a `UIRef` reads as inside worklets: the node's native handle, or null when it isn't mounted. */
export type UIRefTarget = { readonly target: object } | null;

/**
 * How UI values reach the UI runtime and native. `native.ts` provides the real one (worklets
 * and the SolidUI C++ module); tests install one that runs the graph in the same runtime.
 */
export interface UIBridge {
  /** Makes `handle` cross to the UI runtime as the graph's reader for `data`. */
  register(handle: object, data: UIRefData): void;
  /** Runs `ops` on the UI runtime and waits for them: the JS thread blocks meanwhile. */
  deliver(ops: UIOp[]): void;
  /** Runs `fn`, a worklet, on the UI runtime with `args`, and returns its result: JS blocks meanwhile. */
  runSync<A extends unknown[], R>(fn: (...args: A) => R, args: A): R;
  /** Runs `fn`, a worklet, on the UI runtime later (on Android, a main-thread task); the promise has its result. */
  runAsync<A extends unknown[], R>(fn: (...args: A) => R, args: A): Promise<R>;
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
    `@vipierozan99/solid-native-animated: ${where} takes a worklet. Make "worklet" the function's first statement, or pass it where ` +
      `the Babel plugin (@vipierozan99/solid-native-animated/babel) sees it: straight to createUIMemo or an on<Event>UI prop, as a ` +
      `literal or the name of a function declared in the same file, with createUIMemo imported from "@vipierozan99/solid-native-animated".`,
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
  disposeWithOwner(data, "createUIValue");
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
  disposeWithOwner(data, "createUIMemo");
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
  const { stop } = watch(source, (next) => setBox({ value: next as T }));
  cleanupWithOwner(stop, "toJS");
  return () => box().value;
}

/**
 * Calls `fn` on JS with each new value of a UI value or memo, like `toJS` but without a
 * signal. Stops with the current owner, or when the returned function is called.
 */
export function watchUI<T>(source: UIMemo<T>, fn: (value: T) => void): () => void {
  const { stop } = watch(source, (next) => fn(next as T));
  if (getOwner()) onCleanup(stop);
  return stop;
}

/**
 * Sends `source`'s values to native's layout transitions as progress `id`, from the UI thread,
 * until `stop` or the owner's disposal. Transitions configured with `progress: id`
 * follow it.
 */
export function driveNative(source: UIMemo<number>): { id: number; stop(): void } {
  const watcher = watch(source, "native");
  if (getOwner()) onCleanup(watcher.stop);
  return watcher;
}

/**
 * Runs `fn`, a worklet, on the UI thread now and whenever the UI values it read change: in the
 * same frame as the animation step or event that changed them, before anything is drawn. For
 * side effects that aren't props (handing values to a native drawing, as @vipierozan99/solid-native-skia
 * does). Tracked dynamically, as a memo. Stops with the current owner, or when the returned
 * function is called.
 */
export function createUIEffect(fn: () => void): () => void {
  assertWorklet(fn, "createUIEffect");
  const data: UIRefData = { id: ++nextId, fn };
  const memo = makeHandle<void>(data);
  disposeWithOwner(data, "createUIEffect");
  const { stop } = watch(memo, "effect");
  if (getOwner()) onCleanup(stop);
  return stop;
}

/**
 * Runs `fn`, a worklet, on the UI runtime now and returns what it returns; the JS thread waits.
 * UI values read there have their current value (one made in this JS task, its initial one).
 * Blocking: for occasional work that must finish before JS goes on, never per frame.
 */
export function runOnUISync<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): R {
  assertWorklet(fn, "runOnUISync");
  return getBridge().runSync(fn, args);
}

// A worklet declaration: the worklets plugin makes it a constant, so it stays above its use.
function readSource<T>(source: UIMemo<T>): T {
  "worklet";
  return source();
}

/**
 * The current value of a UI value or memo, read from JS: Reanimated's `sv.value` on the JS
 * thread. `runOnUISync` underneath, so JS waits for the UI runtime's lock (until the UI thread
 * finishes the frame it's on, if it's in one). Untracked: for a value JS reacts to, use `toJS`.
 * A `set` from JS reaches the UI thread with the commit of its task, so a read in the same task
 * returns the value from before it.
 */
export function readOnUI<T>(source: UIMemo<T>): T {
  return getBridge().runSync(readSource, [source as UIMemo<unknown>]) as T;
}

/**
 * A watcher on the UI graph: `source`'s values go to `sink` on JS, to native's progress
 * (`"native"`), or nowhere (`"effect"`: reading `source` is the point), until `stop`, which is
 * idempotent.
 */
function watch(source: UIMemo<unknown>, sink: ((value: unknown) => void) | "native" | "effect"): { id: number; stop(): void } {
  const id = ++nextId;
  if (typeof sink === "function") sinks.set(id, sink);
  queue([sink === "native" ? "drive" : sink === "effect" ? "effect" : "watch", id, source as never]);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    sinks.delete(id);
    queue(["unwatch", id]);
  };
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

/** A UI value or memo goes from the UI thread with its owner (see {@link cleanupWithOwner}). */
function disposeWithOwner(data: UIRefData, what: string): void {
  cleanupWithOwner(() => {
    data.disposed = true;
    queue(["dispose", data.id]);
  }, what);
}

/**
 * Runs `cleanup` with the current owner (the renderer's policy, `cleanupWithOwner`): what
 * lives on the UI thread and has no other way to stop goes with its owner.
 */
function cleanupWithOwner(cleanup: () => void, what: string): void {
  ownerCleanup(cleanup, "@vipierozan99/solid-native-animated", () =>
    `@vipierozan99/solid-native-animated: ${what} was called with no owner (after an await, or in an event handler or timer), so ` +
    `what it made is never disposed and stays on the UI thread. Call it while the component is created, or inside a root.`,
  );
}

export function getBridge(): UIBridge {
  if (!bridge) throw new Error("@vipierozan99/solid-native-animated: no UI bridge (import the package's entry point).");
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
  /** Instead of style changes: a UI-thread event handler (`on<Event>UI`), or null to remove it. */
  event?: { type: string; handler: unknown; consume: boolean; key: string };
  /** Instead of style changes: a ref to point at the node's native handle once it's committed. */
  ref?: UIRef;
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
      ops.push([
        "listen",
        op.node.tag,
        getBridge().target(op.node),
        op.event.type,
        op.event.handler as never,
        op.event.consume,
        op.event.key,
      ]);
    } else if (op.node.shadow && op.ref) {
      // Unless it moved to another node meanwhile.
      if (op.ref.node === op.node) ops.push(["set", op.ref as never, { target: getBridge().target(op.node) }]);
    } else if (op.node.shadow) ops.push(["bind", op.node.tag, getBridge().target(op.node), op.changes]);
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
  // For core's TextInput (docs/textinput.md): its UI-thread side, without core importing this package.
  thread: {
    runSync: <A extends unknown[], R>(fn: (...args: A) => R, args: A): R => getBridge().runSync(fn, args),
    runAsync: <A extends unknown[], R>(fn: (...args: A) => R, args: A): Promise<R> => getBridge().runAsync(fn, args),
  },
  update(node: HostNode, changes: Record<string, unknown>): void {
    queue({ node, changes });
    unbindWithOwner(node);
  },
  event(node: HostNode, name: string, handler: unknown): void {
    if (handler !== null && typeof handler !== "function") {
      throw new Error(`${name} takes a worklet, got ${typeof handler}.`);
    }
    if (handler !== null) assertWorklet(handler, name);
    setUIListener(node, name, name, handler);
  },
  jsHandlerChanged(node: HostNode, name: string): void {
    for (const [key, listener] of uiEventHandlers(node)) if (listener.name === name) queueListen(node, key);
  },
};

/**
 * Sets (or with null, removes) one of a node's UI-thread handlers: `key` is the prop's name for
 * an `on<Event>UI` prop, or a helper's own key; `name` is the prop it listens like.
 */
function setUIListener(node: HostNode, key: string, name: string, handler: unknown, fromRef = false): void {
  uiEventHandlers(node).set(key, { name, handler });
  // The renderer tells us when the JS handler for the same event changes (see queueListen).
  (node.uiEvents ??= new Set()).add(name);
  queueListen(node, key);
  if (handler === null) uiEventHandlers(node).delete(key);
  unbindWithOwner(node, fromRef);
}

/**
 * Listens for one of a node's UI handlers (`onScrollUI`), or stops. Without a JS handler for the
 * same event (`onScroll`), native keeps the event from JS, so JS doesn't wake for every
 * scroll; touches always go on, for `onTouch*` handlers in JS.
 */
function queueListen(node: HostNode, key: string): void {
  const listener = uiEventHandlers(node).get(key);
  if (!listener) return;
  const type = uiEventType(listener.name)!;
  const consume = !type.startsWith("topTouch") && typeof node.handlers[listener.name.slice(0, -2)] !== "function";
  queue({ node, changes: {}, event: { type, handler: listener.handler, consume, key } });
}

function uiEventHandlers(node: HostNode): Map<string, { name: string; handler: unknown }> {
  let map = eventHandlers.get(node);
  if (!map) eventHandlers.set(node, (map = new Map()));
  return map;
}

interface RefState {
  node: HostNode | null;
  /** Handlers that go with the ref to whichever node it's on (`createScrollOffset`), by key. */
  listeners: Map<string, { name: string; handler: unknown }>;
}

/**
 * A ref for worklets (see {@link UIRef}). On the UI thread it reads as `{ target }` once its
 * node is committed, and null before and after.
 */
export function createUIRef(): UIRef {
  const data: UIRefData = { id: ++nextId, init: null };
  const state: RefState = { node: null, listeners: new Map() };
  const handle = ((node?: HostNode) => {
    if (node === undefined) {
      const graph = getBridge().uiGraph();
      if (graph) return graph.reader(data)();
      throw new Error("A UIRef can only be read inside worklets on the UI runtime; pass it as a ref.");
    }
    attachRef(handle, state, node ?? null);
  }) as UIRef;
  Object.defineProperty(handle, "node", { get: () => state.node });
  refStates.set(handle, state);
  getBridge().register(handle, data);
  disposeWithOwner(data, "createUIRef");
  return handle;
}

function attachRef(handle: UIRef, state: RefState, node: HostNode | null): void {
  const previous = state.node;
  if (previous === node) return;
  if (previous) {
    refsOn(previous).delete(handle);
    for (const key of state.listeners.keys()) setUIListener(previous, key, state.listeners.get(key)!.name, null, true);
  }
  state.node = node;
  if (!node) {
    queue(["set", handle as never, null]);
    return;
  }
  refsOn(node).add(handle);
  queue({ node, changes: {}, ref: handle });
  for (const [key, listener] of state.listeners) setUIListener(node, key, listener.name, listener.handler, true);
  unbindWithOwner(node, true);
}

function refsOn(node: HostNode): Set<UIRef> {
  let set = nodeRefs.get(node);
  if (!set) nodeRefs.set(node, (set = new Set()));
  return set;
}

/**
 * Adds a UI-thread handler for event prop `name` (`onScrollUI`) to whatever node `ref` is on,
 * beside the node's own `on<Event>UI` prop, until the current owner is disposed.
 */
export function addRefListener(ref: UIRef, name: string, handler: unknown): void {
  const state = refStates.get(ref);
  if (!state) throw new Error("@vipierozan99/solid-native-animated: expected a ref made by createUIRef.");
  assertWorklet(handler, name);
  const key = `${name}#${++nextId}`;
  state.listeners.set(key, { name, handler });
  if (state.node) setUIListener(state.node, key, name, handler);
  cleanupWithOwner(() => {
    state.listeners.delete(key);
    if (state.node) setUIListener(state.node, key, name, null);
  }, "addRefListener");
}

/**
 * A scroll view's scroll offset as a UI value (Reanimated's `useScrollViewOffset`): pass the
 * same ref to the scroll view. Vertical unless `horizontal`. Its `onScrollUI` keeps working.
 */
export function createScrollOffset(ref: UIRef, options?: { horizontal?: boolean }): UIMemo<number> {
  const offset = createUIValue(0);
  const horizontal = options?.horizontal === true;
  const handler = (event: { contentOffset: { x: number; y: number } }) => {
    "worklet";
    offset.set(horizontal ? event.contentOffset.x : event.contentOffset.y);
  };
  addRefListener(ref, "onScrollUI", handler);
  return offset;
}

/**
 * Unbinds the node with its owner. `deferred` from a ref callback, where Solid forbids
 * `onCleanup`: after the commit instead.
 */
function unbindWithOwner(node: HostNode, deferred = false): void {
  if (deferred) return afterCommit(() => unbindWithOwner(node), false);
  if (boundNodes.has(node)) return;
  // Removed in the batch that bound it: its owner is gone, and with it the cleanup below.
  if (node.owner && isDisposed(node.owner)) return unbind(node);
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
  // Refs on it read null again; a ref that moves to another node later attaches anew.
  const refs = nodeRefs.get(node);
  if (refs) {
    for (const ref of refs) {
      const state = refStates.get(ref)!;
      if (state.node === node) state.node = null;
      queue(["set", ref as never, null]);
    }
    nodeRefs.delete(node);
  }
  eventHandlers.delete(node);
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
const eventHandlers = new WeakMap<HostNode, Map<string, { name: string; handler: unknown }>>();
const refStates = new WeakMap<UIRef, RefState>();
const nodeRefs = new WeakMap<HostNode, Set<UIRef>>();
