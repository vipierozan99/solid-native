import { createRoot as createOwnerRoot, flush, getOwner, type Owner } from "solid-js";
import { getFabric, getSolidNative, type FabricUIManager, type MeasureCallback, type RawProps, type ShadowNode, type SolidNativeModule } from "./binding";
import { flattenStyle, toNativeValue } from "./props";

/**
 * Strategy A (docs/architecture.md §4): a mutable JS mirror of the host tree. Solid's
 * renderer mutates mirrors; each mutation marks the node and its ancestors dirty, and one
 * commit per flush clones only the dirty paths and calls `completeRoot` once. Clean subtrees
 * reuse their last ShadowNode, so Fabric's differ short-circuits on them by pointer.
 */
export class HostNode {
  /** Even tags, like ReactFabric; surface (root) tags are assigned by native. */
  readonly tag = (nextTag += 2);
  parent: HostNode | null = null;
  readonly children: HostNode[] = [];
  /** Function props by name, looked up at event dispatch; native only sees `true`. */
  readonly handlers: Record<string, EventHandler> = {};
  /** Full current native props (flattened, processed); what `createNode` gets. */
  readonly nativeProps: RawProps = {};
  /** Native props changed since the last commit, `null` meaning reset. */
  pendingProps: RawProps | null = null;
  childrenChanged = false;
  /** This node or a descendant changed since the last commit; set on every ancestor up to the root. */
  dirty: boolean;
  /** Last ShadowNode built for this node; `null` until its first commit. */
  shadow: ShadowNode | null = null;
  /** The surface (root tag) its ShadowNode was created in, which Fabric fixes for its lifetime. */
  surface = -1;
  style: Record<string, unknown> = {};
  /**
   * Style keys owned by the UI thread (see {@link setUIPropsHandler}): once a key has held a
   * UI value, its later values go to the handler too, never to the JS commit.
   */
  uiKeys: Set<string> | null = null;
  /** The UI-thread event handler props (`onScrollUI`, ...) it has had. */
  uiEvents: Set<string> | null = null;
  /** The reactive owner the node was created under: its lifetime, for UI-thread bindings. */
  owner: Owner | null = null;
  /** Experimental (docs/layout-spike.md): runs when Solid removes the node, which stays until it calls `done`. */
  exiting: ExitHandler | null = null;
  /** Removed by Solid, still mounted while its exit runs. Solid never sees it again. */
  ghost = false;

  constructor(
    /** Fixed once built; before that `insertNode` may switch a text between RCTText and RCTVirtualText. */
    public viewName: string,
    /** Set only on surface roots. */
    readonly rootTag?: number,
  ) {
    // Sentinels never reach native, so they never need building.
    this.dirty = viewName !== SENTINEL;
  }

  get virtual(): boolean {
    return this.viewName === SENTINEL;
  }

  /**
   * Like RN's `HostInstance.measure`. Commits pending changes first, so the layout read is
   * current (architecture §8: the equivalent of reading layout in `useLayoutEffect`). Like
   * React's host instances, never calls back for a node that isn't in a surface; Fabric would
   * report zeros, which look like a real layout. Reading layout with changes pending costs an
   * extra commit in the task, as forcing layout does in a browser.
   */
  measure(callback: MeasureCallback): void {
    // Solid's pending work first: a write just before this call hasn't reached the tree yet.
    flush();
    if (scheduled) commit();
    if (this.shadow && this.isAttached) getFabric().measure(this.shadow, callback);
  }

  /**
   * Sends a view command (RN's `dispatchCommand`). Commits pending changes first, so a node
   * created in this task exists natively; a node not in a surface gets nothing.
   */
  dispatchCommand(name: string, args: unknown[]): void {
    flush();
    if (scheduled) commit();
    if (this.shadow && this.isAttached) getFabric().dispatchCommand(this.shadow, name, args);
  }

  /** Whether the node is in a surface's tree (it may not be committed yet). */
  get isAttached(): boolean {
    let node: HostNode = this;
    while (node.parent) node = node.parent;
    return node.viewName === ROOT;
  }
}

export function createRoot(rootTag: number): HostNode {
  const root = new HostNode(ROOT, rootTag);
  roots.add(root);
  return root;
}

export function releaseRoot(root: HostNode): void {
  commitRoot(root, getFabric());
  roots.delete(root);
}

/**
 * Commits every surface with pending changes (at most one `completeRoot` per surface), then
 * runs the {@link afterCommit} callbacks.
 */
export function commit(): void {
  scheduled = false;
  if (roots.size > 0) {
    const fabric = getFabric();
    for (const root of roots) commitRoot(root, fabric);
  }
  if (afterCommitCallbacks.length === 0) return;
  const callbacks = afterCommitCallbacks.splice(0);
  let failed = false;
  let error: unknown;
  for (const callback of callbacks) {
    try {
      callback();
    } catch (e) {
      if (!failed) error = e;
      failed = true;
    }
  }
  if (failed) throw error;
}

/**
 * Runs `callback` right after the next commit, in the same rendering update, and makes sure
 * there is one even if nothing in the tree changes. Values handed to the UI thread must be
 * delivered there to mount with the commit they belong to (architecture §9.1,
 * docs/ui-thread-spike.md, "Same frame").
 */
export function afterCommit(callback: () => void): void {
  afterCommitCallbacks.push(callback);
  if (!scheduled) {
    scheduled = true;
    scheduleCommit();
  }
}

/**
 * Lets a package that drives props from the UI thread (`@solid-native/animated`) take over
 * style keys whose values live there. Values the handler recognizes never reach the JS
 * commit; neither do later values of the same key on the same node, because the UI thread's
 * record of the key would override them in every commit.
 */
export interface UIPropsHandler {
  /** Whether a style value holds UI values (at any depth, e.g. inside `transform`). */
  isUIValue(value: unknown): boolean;
  /**
   * The node's UI-owned style keys that changed: their new values, processed like native
   * props unless they hold UI values, and `null` for a key that was removed.
   */
  update(node: HostNode, changes: Record<string, unknown>): void;
  /**
   * A UI-thread event handler prop, `on<Event>UI` (e.g. `onScrollUI`): its worklet, or `null`
   * when removed. These never reach native props or JS event dispatch.
   */
  event?(node: HostNode, name: string, handler: unknown): void;
  /** The node's JS handler for an event it has a UI handler for (`onScroll` for `onScrollUI`) changed. */
  jsHandlerChanged?(node: HostNode, name: string): void;
}

/** `onScrollUI` → `topScroll`: the event a UI-thread handler prop listens to, or null. */
export function uiEventType(prop: string): string | null {
  // Called for every prop set: string checks first, no regex.
  if (prop.length < 5 || !prop.endsWith("UI") || !prop.startsWith("on")) return null;
  const first = prop.charCodeAt(2);
  return first >= 65 && first <= 90 ? `top${prop.slice(2, -2)}` : null;
}

/** Whether `value` is a UI-thread value (`@solid-native/animated`'s), for the devtools. */
export function isUIValue(value: unknown): boolean {
  return uiHandler !== null && uiHandler.isUIValue(value);
}

export function setUIPropsHandler(handler: UIPropsHandler | null): void {
  uiHandler = handler;
}

export const hostOps = {
  createElement(viewName: string, staticProps?: Record<string, unknown>): HostNode {
    const node = new HostNode(viewName);
    node.owner = getOwner();
    if (staticProps) for (const key in staticProps) setProperty(node, key, staticProps[key]);
    return node;
  },
  createTextNode(text: string): HostNode {
    const node = new HostNode(RAW_TEXT);
    node.nativeProps.text = text;
    return node;
  },
  // Solid uses empty text nodes as list anchors; native would reject raw text outside <Text>.
  createSentinel: () => new HostNode(SENTINEL),
  isTextNode: (node: HostNode) => node.viewName === RAW_TEXT,
  replaceText(node: HostNode, text: string): void {
    updateNativeProp(node, "text", text);
    devtoolsHook?.textChanged(node);
  },
  setProperty,
  insertNode(parent: HostNode, node: HostNode, anchor?: HostNode): void {
    if (node.viewName === RAW_TEXT && !TEXT_CONTAINERS.has(parent.viewName)) {
      throw new Error(
        `Text strings must be rendered within a <Text> component. Text: "${String(node.nativeProps.text)}"`,
      );
    }
    // Like RN's TextAncestorContext: a Text inside a text container is a span of its paragraph.
    // Only before the node's first build, since Fabric can't change a ShadowNode's component.
    if (!node.shadow && TEXT_CONTAINERS.has(node.viewName)) {
      node.viewName = TEXT_CONTAINERS.has(parent.viewName) ? "RCTVirtualText" : "RCTText";
    }
    if (node.parent) detach(node.parent, node);
    const index = anchor ? parent.children.indexOf(anchor) : -1;
    if (index < 0) parent.children.push(node);
    else parent.children.splice(index, 0, node);
    node.parent = parent;
    if (!node.virtual) {
      childrenChanged(parent);
      devtoolsHook?.inserted(parent, node);
    }
  },
  removeNode(parent: HostNode, node: HostNode): void {
    if (node.ghost || node.parent !== parent) return;
    if (node.exiting && node.shadow && !node.virtual && startExit(parent, node)) return;
    detach(parent, node);
  },
  getParentNode: (node: HostNode) => node.parent ?? undefined,
  // Ghosts (nodes whose exit is running) are invisible to Solid.
  getFirstChild: (node: HostNode) => node.children.find((child) => !child.ghost),
  // O(siblings); fine for M1, M2's C++ handles keep sibling links natively.
  getNextSibling(node: HostNode): HostNode | undefined {
    const siblings = node.parent?.children;
    if (!siblings) return undefined;
    for (let i = siblings.indexOf(node) + 1; i < siblings.length; i++) if (!siblings[i]!.ghost) return siblings[i];
    return undefined;
  },
};

function setProperty(node: HostNode, name: string, value: unknown): void {
  // __self/__source come from React's dev JSX transforms (e.g. @react-native/babel-preset); __self
  // is the global object, which native would try to convert until it runs out of memory.
  if (name === "children" || name === "ref" || name === "__self" || name === "__source") return;
  if (name === "style") return setStyle(node, value);
  if (name === "exiting") {
    node.exiting = typeof value === "function" ? (value as ExitHandler) : null;
    return;
  }
  if (uiHandler?.event && uiEventType(name)) {
    (node.uiEvents ??= new Set()).add(name);
    return uiHandler.event(node, name, value ?? null);
  }
  if (typeof value === "function") node.handlers[name] = value as EventHandler;
  else delete node.handlers[name];
  // A JS handler for an event a UI handler also takes: the UI side decides whether JS sees it.
  if (node.uiEvents?.has(`${name}UI`)) uiHandler?.jsHandlerChanged?.(node, `${name}UI`);
  updateNativeProp(node, name, toNativeValue(name, value, node.viewName));
  devtoolsHook?.propChanged(node);
}

function detach(parent: HostNode, node: HostNode): void {
  const index = parent.children.indexOf(node);
  if (index < 0) return;
  parent.children.splice(index, 1);
  node.parent = null;
  if (!node.virtual) {
    childrenChanged(parent);
    devtoolsHook?.removed(parent, node);
  }
}

/** What an exit handler gets (experimental; docs/layout-spike.md). */
export interface ExitContext {
  readonly node: HostNode;
  /** The node's last committed frame, relative to its parent. */
  readonly frame: { x: number; y: number; width: number; height: number };
  /** Sets style on the ghost, over its last style and the absolute position that pins it. */
  setStyle(style: Record<string, unknown>): void;
  /** Unmounts the ghost. */
  done(): void;
}
export type ExitHandler = (exit: ExitContext) => void;

/**
 * Experimental exit (docs/layout-animations-research.md, design A): keeps a node Solid removed
 * mounted as a ghost, pinned `position: absolute` at its last frame so its siblings reflow at
 * once, until its exit handler calls `done`. Its owner is already disposed: its content is
 * frozen. False, removing it now, if it has no committed layout.
 */
function startExit(parent: HostNode, node: HostNode): boolean {
  let frame: ExitContext["frame"] | undefined;
  getFabric().measure(node.shadow!, (x, y, width, height) => {
    frame = { x, y, width, height };
  });
  if (!frame || (frame.width === 0 && frame.height === 0)) return false;
  node.ghost = true;
  const base: Record<string, unknown> = {};
  for (const key in node.style) if (!key.startsWith("margin")) base[key] = node.style[key];
  const pin = { position: "absolute", left: frame.x, top: frame.y, width: frame.width, height: frame.height, margin: 0 };
  setStyle(node, { ...base, ...pin });
  // The node's owner is disposed (or about to be, in this flush): UI-thread bindings the exit
  // makes on the ghost live under an owner of their own, made with the handler's run below
  // (Solid doesn't allow making one here, in its render effect), until `done`.
  let disposeOwner: (() => void) | undefined;
  let finished = false;
  const exit: ExitContext = {
    node,
    frame,
    setStyle: (style) => {
      if (!finished) setStyle(node, { ...base, ...pin, ...style });
    },
    done: () => {
      if (finished) return;
      finished = true;
      node.ghost = false;
      if (node.parent) detach(node.parent, node);
      disposeOwner?.();
    },
  };
  // After this flush's disposals: the old owner's cleanup unbinds the node's UI-thread keys,
  // and must not undo what the exit binds. A microtask still lands in this task's commit.
  queueMicrotask(() => {
    if (finished) return;
    try {
      // Under the ghost's owner: what the handler creates (UI values) lives until `done`.
      createOwnerRoot((dispose) => {
        disposeOwner = dispose;
        node.owner = getOwner();
        node.exiting!(exit);
      });
    } catch (error) {
      exit.done();
      throw error;
    }
  });
  return true;
}

function setStyle(node: HostNode, style: unknown): void {
  const next = flattenStyle(style);
  let ui: Record<string, unknown> | undefined;
  for (const key in node.style) {
    if (key in next) continue;
    if (node.uiKeys?.has(key)) (ui ??= {})[key] = null;
    else updateNativeProp(node, key, null);
  }
  for (const key in next) {
    const value = next[key];
    const isUI = uiHandler !== null && uiHandler.isUIValue(value);
    if (isUI || node.uiKeys?.has(key)) {
      if (!node.uiKeys) {
        node.uiKeys = new Set();
        // The UI thread writes these to the native view, so there must be one: a view whose
        // committed props don't form one (a borderRadius with a UI backgroundColor) would be
        // flattened, and the UI-thread props drawn without the rest of its style.
        if (!("collapsable" in node.nativeProps)) updateNativeProp(node, "collapsable", false);
      }
      node.uiKeys.add(key);
      if (value !== node.style[key]) (ui ??= {})[key] = isUI ? value : toNativeValue(key, value);
    } else {
      updateNativeProp(node, key, toNativeValue(key, value));
    }
  }
  node.style = next;
  if (ui) uiHandler?.update(node, ui);
  devtoolsHook?.propChanged(node);
}

function updateNativeProp(node: HostNode, key: string, value: unknown): void {
  if (value === null) {
    if (!(key in node.nativeProps)) return;
    delete node.nativeProps[key];
  } else {
    if (node.nativeProps[key] === value) return;
    node.nativeProps[key] = value;
  }
  // Before the first commit, createNode sends the full nativeProps anyway.
  if (node.shadow) {
    (node.pendingProps ??= {})[key] = value;
    markDirty(node);
  }
}

function childrenChanged(node: HostNode): void {
  node.childrenChanged = true;
  markDirty(node);
}

function markDirty(node: HostNode): void {
  // Stopping at the first dirty ancestor keeps marking amortized O(1) per flush.
  for (let n: HostNode | null = node; n && !n.dirty; n = n.parent) n.dirty = true;
  if (!scheduled) {
    scheduled = true;
    scheduleCommit();
  }
}

/**
 * Commits once per task, at its "update the rendering" step, through the renderer's C++
 * module (architecture §9.2): after every microtask of the task, so promise continuations and
 * batched events can't cause a second commit. Without the module (tests, or an app that
 * doesn't link it), commits in a microtask, which runs after Solid's microtask flush.
 */
function scheduleCommit(): void {
  const native = getSolidNative();
  if (native) {
    if (native !== callbackSetOn) {
      native.setRenderingCallback(renderingUpdate);
      callbackSetOn = native;
    }
    const root = roots.values().next().value;
    if (native.scheduleRenderingUpdate(root?.rootTag ?? -1)) return;
  }
  queueMicrotask(commit);
}

/**
 * Native calls this outside the task's error handling, so an error is rethrown from a
 * microtask, which RN reports like any task error (at the next task's microtask checkpoint).
 */
function renderingUpdate(): void {
  try {
    commit();
  } catch (error) {
    queueMicrotask(() => {
      throw error;
    });
  }
}

/** What one `completeRoot` did and cost; see {@link observeCommits}. */
export interface CommitStats {
  rootTag: number;
  /**
   * `performance.now()` before building the tree, before calling `completeRoot` (the tree is
   * built), and after it returned. `end - built` is Fabric's commit: layout, diff and the
   * mount transaction, run synchronously on the JS thread.
   */
  start: number;
  built: number;
  end: number;
  /** ShadowNodes made this commit: `createNode` and `cloneNode*` calls. */
  created: number;
  cloned: number;
}

/**
 * Calls `observer` after every `completeRoot`, for instrumentation (the on-device mount checks
 * and the benchmark). One observer at a time; returns a function that removes it.
 */
export function observeCommits(observer: (stats: CommitStats) => void): () => void {
  commitObserver = observer;
  return () => {
    if (commitObserver === observer) commitObserver = null;
  };
}

function commitRoot(root: HostNode, fabric: FabricUIManager): void {
  if (!root.dirty) return;
  const start = commitObserver ? performance.now() : 0;
  created = cloned = 0;
  const children = buildChildren(root, root.rootTag!, fabric);
  const built = commitObserver ? performance.now() : 0;
  fabric.completeRoot(root.rootTag!, children);
  root.dirty = false;
  root.childrenChanged = false;
  commitObserver?.({ rootTag: root.rootTag!, start, built, end: performance.now(), created, cloned });
}

function build(node: HostNode, rootTag: number, fabric: FabricUIManager): ShadowNode {
  if (node.shadow !== null && node.surface !== rootTag) {
    // A move within a surface keeps the node's native view (cpp/Reparenting.cpp); one to another
    // surface would need a new ShadowNode and tag for the whole subtree, and UI-thread bindings
    // moved to them. Nothing does that yet.
    throw new Error(
      `Solid Native: ${node.viewName}#${node.tag} was moved from surface ${node.surface} to surface ${rootTag}. ` +
        "Moving nodes between surfaces isn't supported: create new ones.",
    );
  }
  if (!node.dirty) return node.shadow!;
  let shadow: ShadowNode;
  if (node.shadow === null) {
    shadow = fabric.createNode(node.tag, node.viewName, rootTag, { ...node.nativeProps }, node);
    node.surface = rootTag;
    created++;
    for (const child of node.children) {
      if (!child.virtual) fabric.appendChild(shadow, build(child, rootTag, fabric));
    }
  } else {
    // A rebuilt child always has a new ShadowNode, so the parent must point at it.
    const newChildren = node.childrenChanged || node.children.some((c) => c.dirty);
    const props = node.pendingProps;
    if (newChildren || props) cloned++;
    if (newChildren) {
      const children = buildChildren(node, rootTag, fabric);
      shadow = props
        ? fabric.cloneNodeWithNewChildrenAndProps(node.shadow, children, props)
        : fabric.cloneNodeWithNewChildren(node.shadow, children);
    } else if (props) {
      shadow = fabric.cloneNodeWithNewProps(node.shadow, props);
    } else {
      shadow = node.shadow;
    }
  }
  node.shadow = shadow;
  node.pendingProps = null;
  node.childrenChanged = false;
  node.dirty = false;
  return shadow;
}

function buildChildren(node: HostNode, rootTag: number, fabric: FabricUIManager): ShadowNode[] {
  const children: ShadowNode[] = [];
  for (const child of node.children) if (!child.virtual) children.push(build(child, rootTag, fabric));
  return children;
}

// Handlers are called with event objects built in ./events.ts; responder negotiation handlers return booleans.
export type EventHandler = (event: never) => unknown;

let nextTag = 0;
let commitObserver: ((stats: CommitStats) => void) | null = null;
// Per-commit counters for CommitStats.
let created = 0;
let cloned = 0;
let scheduled = false;
let callbackSetOn: SolidNativeModule | undefined;
let uiHandler: UIPropsHandler | null = null;
const afterCommitCallbacks: (() => void)[] = [];
const roots = new Set<HostNode>();

/** The surfaces' roots, for the devtools (./devtools.ts). */
export function liveRoots(): ReadonlySet<HostNode> {
  return roots;
}

/** Tree changes, for the devtools' Elements tab (./devtools.ts). Dev only; `null` otherwise. */
export interface DevtoolsHook {
  inserted(parent: HostNode, node: HostNode): void;
  removed(parent: HostNode, node: HostNode): void;
  propChanged(node: HostNode): void;
  textChanged(node: HostNode): void;
}
let devtoolsHook: DevtoolsHook | null = null;
export function setDevtoolsHook(hook: DevtoolsHook | null): void {
  devtoolsHook = hook;
}

const ROOT = "__SolidNativeRoot";
const SENTINEL = "__SolidNativeSentinel";
export const RAW_TEXT = "RCTRawText";
const TEXT_CONTAINERS = new Set(["RCTText", "RCTVirtualText"]);
