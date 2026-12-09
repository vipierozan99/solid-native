import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { createRenderEffect, createSignal, getOwner, onCleanup, untrack, type Accessor } from "solid-js";
import type { UIAnimation } from "./animations";
import type { UIGraph, UIOp, UIRefData } from "./graph";
import {
  assertWorklet as assertLayerWorklet,
  bindNode,
  cleanupUIWithOwner,
  getUILayerBridge,
  onUnbind,
  queueForNode,
  queueUI,
  setUIListener,
  setUIValueHandler,
} from "@vipierozan99/solid-native-core/ui";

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
 * How UI values reach the UI runtime and native, beside the UI-thread layer's bridge (ui/layer.ts:
 * running worklets, targets, the ops queue). `native.ts` provides the real one (worklets and the
 * SolidUI C++ module); tests install one that runs the graph in the same runtime.
 */
export interface UIBridge {
  /** Makes `handle` cross to the UI runtime as the graph's reader for `data`. */
  register(handle: object, data: UIRefData): void;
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
}

/** A clear error for a plain function where a worklet must go (see the layer's `assertWorklet`). */
export function assertWorklet(fn: unknown, where: string): void {
  assertLayerWorklet(fn, `@vipierozan99/solid-native-animated: ${where}`);
}

export function setUIBridge(next: UIBridge): void {
  bridge = next;
  setUIValueHandler({
    isUIValue,
    update(node: HostNode, changes: Record<string, unknown>): void {
      queueForNode(node, (target): UIOp => ["bind", node.tag, target, changes]);
      bindNode(node);
    },
  });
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
  return getUILayerBridge().runSync(fn, args);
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
  return getUILayerBridge().runSync(readSource, [source as UIMemo<unknown>]) as T;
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
  cleanupUIWithOwner(cleanup, what, "@vipierozan99/solid-native-animated");
}

export function getBridge(): UIBridge {
  if (!bridge) throw new Error("@vipierozan99/solid-native-animated: no UI bridge (import the package's entry point).");
  return bridge;
}

function queue(op: UIOp): void {
  queueUI(op);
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
  // Unless it moved to another node meanwhile.
  queueForNode(node, (target): UIOp | null => (state.node === node ? ["set", handle as never, { target }] : null));
  for (const [key, listener] of state.listeners) setUIListener(node, key, listener.name, listener.handler, true);
  bindNode(node, true);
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

// Refs on a node the UI thread forgets read null again; a ref that moves to another node later
// attaches anew.
onUnbind((node) => {
  const refs = nodeRefs.get(node);
  if (!refs) return;
  for (const ref of refs) {
    const state = refStates.get(ref)!;
    if (state.node === node) state.node = null;
    queue(["set", ref as never, null]);
  }
  nodeRefs.delete(node);
});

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
const sinks = new Map<number, (value: unknown) => void>();
const refStates = new WeakMap<UIRef, RefState>();
const nodeRefs = new WeakMap<HostNode, Set<UIRef>>();
