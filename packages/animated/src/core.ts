import { afterCommit, setUIPropsHandler, type HostNode } from "@solid-native/renderer";
import { createRenderEffect, getOwner, onCleanup, runWithOwner, untrack } from "solid-js";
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
   * it with the next commit, so the change mounts together with that commit's.
   */
  set(value: T): void;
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
}

export function setUIBridge(next: UIBridge): void {
  bridge = next;
  setUIPropsHandler(handler);
}

export function createUIValue<T>(initial: T): UIValue<T> {
  const data: UIRefData = { id: ++nextId, init: initial };
  const handle = makeHandle<T>(data);
  handle.set = (value: T) => {
    const graph = getBridge().onUIThread() ? getBridge().uiGraph() : undefined;
    if (graph) graph.reader(data).set!(value);
    else queue(["set", handle as never, value]);
  };
  disposeWithOwner(data.id);
  return handle;
}

/**
 * A derivation on the UI thread. `fn` must be a worklet; it runs there and is tracked
 * dynamically: what it read last time is what it depends on.
 */
export function createUIMemo<T>(fn: () => T): UIMemo<T> {
  const data: UIRefData = { id: ++nextId, fn };
  const handle = makeHandle<T>(data);
  disposeWithOwner(data.id);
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

function disposeWithOwner(id: number): void {
  if (getOwner()) onCleanup(() => queue(["dispose", id]));
}

function getBridge(): UIBridge {
  if (!bridge) throw new Error("@solid-native/animated: no UI bridge (import the package's entry point).");
  return bridge;
}

// JS's changes for the UI thread, delivered right after the commit of the task that made them.
const pending: (UIOp | PendingBind)[] = [];
let deliveryScheduled = false;

interface PendingBind {
  node: HostNode;
  changes: Record<string, unknown>;
  layoutKeys: string[];
}

function queue(op: UIOp | PendingBind): void {
  pending.push(op);
  if (!deliveryScheduled) {
    deliveryScheduled = true;
    afterCommit(deliver);
  }
}

function deliver(): void {
  deliveryScheduled = false;
  const ops: UIOp[] = [];
  const waiting: PendingBind[] = [];
  for (const op of pending.splice(0)) {
    if (Array.isArray(op)) ops.push(op);
    // A node that hasn't been committed yet has no native side to bind; it will next commit.
    else if (op.node.shadow) ops.push(["bind", op.node.tag, getBridge().target(op.node), op.changes, op.layoutKeys]);
    else waiting.push(op);
  }
  if (ops.length > 0) getBridge().deliver(ops);
  for (const op of waiting) queue(op);
}

const handler = {
  isUIValue,
  update(node: HostNode, changes: Record<string, unknown>): void {
    const layoutKeys = Object.keys(changes).filter((key) => LAYOUT_PROPS.has(key));
    queue({ node, changes, layoutKeys });
    if (!boundNodes.has(node)) {
      boundNodes.add(node);
      if (node.owner) runWithOwner(node.owner, () => onCleanup(() => unbind(node)));
    }
  },
};

function unbind(node: HostNode): void {
  boundNodes.delete(node);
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
