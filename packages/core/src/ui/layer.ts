/**
 * The UI-thread layer, JS side (docs/architecture.md §6): how JS reaches the UI runtime and native.
 *
 * - The bridge: `runSync`/`runAsync` on the UI runtime, a committed node's native handle
 *   (its target), and delivering ops. `native.ts` provides the real one (worklets and the C++
 *   module); tests install one that runs the host in the same runtime (`testing.ts`).
 * - The ops queue: JS's changes for the UI thread reach it right after the commit of the task
 *   that made them, so they mount with that commit. An op for a node waits for its first commit.
 *   Other packages queue theirs (@vipierozan99/solid-native-animated's value graph): one queue, so
 *   they keep their order with the host's.
 * - `on<Event>UI` props and helpers' handlers (`addUIListener`), through the renderer's seam.
 * - A node's UI-thread state goes with its owner (`bindNode`); packages hear of it (`onUnbind`).
 */
import { afterCommit, cleanupWithOwner as ownerCleanup, setUIPropsHandler, uiEventType, type HostNode } from "@vipierozan99/solid-native-renderer";
import { isDisposed, onCleanup, runWithOwner } from "solid-js";
import type { UIHostOp } from "./host";

export interface UILayerBridge {
  /** Runs `ops` on the UI runtime (`__solidUI.receive`) and waits for them: the JS thread blocks meanwhile. */
  deliver(ops: readonly (readonly unknown[])[]): void;
  /** Runs `fn`, a worklet, on the UI runtime with `args`, and returns its result: JS blocks meanwhile. */
  runSync<A extends unknown[], R>(fn: (...args: A) => R, args: A): R;
  /** Runs `fn`, a worklet, on the UI runtime later (on Android, a main-thread task); the promise has its result. */
  runAsync<A extends unknown[], R>(fn: (...args: A) => R, args: A): Promise<R>;
  /** The native handle the UI runtime reaches a committed node through. */
  target(node: HostNode): object;
  /**
   * Whether `fn` was compiled into a worklet. Only the app's bridge knows; elsewhere every
   * function runs where it's called.
   */
  isWorklet?(fn: unknown): boolean;
}

/** What a package that drives props from the UI thread gives the renderer's seam (animated's UI values). */
export interface UIValueHandler {
  /** Whether a style value or prop holds UI values (at any depth, e.g. inside `transform`). */
  isUIValue(value: unknown): boolean;
  /** The node's UI-owned style keys and props that changed (see the renderer's `UIPropsHandler`). */
  update(node: HostNode, changes: Record<string, unknown>): void;
}

let bridge: UILayerBridge | undefined;
let values: UIValueHandler | null = null;

export function setUILayerBridge(next: UILayerBridge): void {
  bridge = next;
  setUIPropsHandler(handler);
}

export function getUILayerBridge(): UILayerBridge {
  if (!bridge) throw new Error("@vipierozan99/solid-native-core: no UI bridge (import the package's entry point).");
  return bridge;
}

/** Whether the bridge is set: the UI runtime is there (in tests, the fake one). */
export function hasUILayer(): boolean {
  return bridge !== undefined;
}

/** The package whose values drive props from the UI thread (one: animated). */
export function setUIValueHandler(next: UIValueHandler | null): void {
  values = next;
}

/**
 * A clear error for a plain function where a worklet must go. Serialized for the UI runtime, a
 * plain function crashes the app with no message (a segfault in Hermes). In release builds too:
 * the check reads one property, and these calls aren't per frame.
 */
export function assertWorklet(fn: unknown, where: string): void {
  if (!bridge?.isWorklet || bridge.isWorklet(fn)) return;
  throw new Error(
    `${where} takes a worklet. Make "worklet" the function's first statement, or pass it where the Babel plugin ` +
      `(@vipierozan99/solid-native-core/babel) sees it: straight to createUIMemo or an on<Event>UI prop, as a literal or ` +
      `the name of a function declared in the same file, with createUIMemo imported from "@vipierozan99/solid-native-animated".`,
  );
}

/**
 * Runs `cleanup` with the current owner (the renderer's policy, `cleanupWithOwner`): what
 * lives on the UI thread and has no other way to stop goes with its owner. `pkg` names who
 * made it, for the warning when there's no owner.
 */
export function cleanupUIWithOwner(cleanup: () => void, what: string, pkg: string): void {
  ownerCleanup(cleanup, pkg, () =>
    `${pkg}: ${what} was called with no owner (after an await, or in an event handler or timer), so ` +
    `what it made is never disposed and stays on the UI thread. Call it while the component is created, or inside a root.`,
  );
}

// JS's changes for the UI thread, delivered right after the commit of the task that made them.
const pending: (readonly unknown[] | NodeOp)[] = [];
/** `deliver` runs after the next commit... */
let deliveryScheduled = false;
/** ...and that commit has been asked for. */
let commitRequested = false;
const noop = () => {};

/** An op for a node: made once the node is committed, from its target (null: no op any more). */
interface NodeOp {
  node: HostNode;
  make(target: object): readonly unknown[] | null;
}

/** Queues an op for the UI runtime, delivered after the next commit. */
export function queueUI(op: readonly unknown[]): void {
  pending.push(op);
  schedule();
}

/**
 * Queues an op for `node`, made from its target once it's committed: a node that isn't in the
 * committed tree yet has no native side; it will at its next commit.
 */
export function queueForNode(node: HostNode, make: (target: object) => readonly unknown[] | null): void {
  pending.push({ node, make });
  schedule();
}

function schedule(): void {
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
  const ops: (readonly unknown[])[] = [];
  const waiting: NodeOp[] = [];
  for (const op of pending.splice(0)) {
    if (Array.isArray(op)) ops.push(op);
    else if ((op as NodeOp).node.shadow) {
      const made = (op as NodeOp).make(getUILayerBridge().target((op as NodeOp).node));
      if (made) ops.push(made);
    } else waiting.push(op as NodeOp);
  }
  if (ops.length > 0) getUILayerBridge().deliver(ops);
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
  isUIValue: (value: unknown) => values !== null && values.isUIValue(value),
  // For core's TextInput (docs/textinput.md): its UI-thread side.
  thread: {
    runSync: <A extends unknown[], R>(fn: (...args: A) => R, args: A): R => getUILayerBridge().runSync(fn, args),
    runAsync: <A extends unknown[], R>(fn: (...args: A) => R, args: A): Promise<R> => getUILayerBridge().runAsync(fn, args),
  },
  update(node: HostNode, changes: Record<string, unknown>): void {
    if (!values) throw new Error("@vipierozan99/solid-native-core: a UI value with no package to drive it.");
    values.update(node, changes);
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
 * an `on<Event>UI` prop, or a helper's own key; `name` is the prop it listens like (`onScrollUI`).
 * `fromRef`: called from a ref callback, where Solid forbids `onCleanup`.
 */
export function setUIListener(node: HostNode, key: string, name: string, handler: unknown, fromRef = false): void {
  uiEventHandlers(node).set(key, { name, handler });
  // The renderer tells us when the JS handler for the same event changes (see queueListen).
  (node.uiEvents ??= new Set()).add(name);
  queueListen(node, key);
  if (handler === null) uiEventHandlers(node).delete(key);
  bindNode(node, fromRef);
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
  const handlerNow = listener.handler;
  queueForNode(node, (target): UIHostOp => ["listen", node.tag, target, type, handlerNow as never, consume, key]);
}

function uiEventHandlers(node: HostNode): Map<string, { name: string; handler: unknown }> {
  let map = eventHandlers.get(node);
  if (!map) eventHandlers.set(node, (map = new Map()));
  return map;
}

/**
 * The node's UI-thread state goes with its owner: when it's disposed, the UI runtime forgets
 * the node (`unbind`), and `onUnbind` listeners hear of it. `deferred` from a ref callback,
 * where Solid forbids `onCleanup`: after the commit instead.
 */
export function bindNode(node: HostNode, deferred = false): void {
  if (deferred) return afterCommit(() => bindNode(node), false);
  if (boundNodes.has(node)) return;
  // Removed in the batch that bound it: its owner is gone, and with it the cleanup below.
  if (node.owner && isDisposed(node.owner)) return unbind(node);
  boundNodes.add(node);
  if (node.owner) runWithOwner(node.owner, () => onCleanup(() => unbind(node)));
}

/** Calls `listener` with each node the UI thread forgets, as it's forgotten. */
export function onUnbind(listener: (node: HostNode) => void): void {
  unbindListeners.add(listener);
}

function unbind(node: HostNode): void {
  boundNodes.delete(node);
  // Ops still waiting for the node's first commit: it won't have one now.
  for (let i = pending.length - 1; i >= 0; i--) {
    const op = pending[i]!;
    if (!Array.isArray(op) && (op as NodeOp).node === node) pending.splice(i, 1);
  }
  queueUI(["unbind", node.tag] satisfies UIHostOp);
  for (const listener of unbindListeners) listener(node);
  eventHandlers.delete(node);
}

const boundNodes = new WeakSet<HostNode>();
const eventHandlers = new WeakMap<HostNode, Map<string, { name: string; handler: unknown }>>();
const unbindListeners = new Set<(node: HostNode) => void>();
