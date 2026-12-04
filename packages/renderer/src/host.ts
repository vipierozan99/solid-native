import { flush } from "solid-js";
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
  style: Record<string, unknown> = {};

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

/** Commits every surface with pending changes: at most one `completeRoot` per surface. */
export function commit(): void {
  scheduled = false;
  if (roots.size === 0) return;
  const fabric = getFabric();
  for (const root of roots) commitRoot(root, fabric);
}

export const hostOps = {
  createElement(viewName: string, staticProps?: Record<string, unknown>): HostNode {
    const node = new HostNode(viewName);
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
    if (node.parent) hostOps.removeNode(node.parent, node);
    const index = anchor ? parent.children.indexOf(anchor) : -1;
    if (index < 0) parent.children.push(node);
    else parent.children.splice(index, 0, node);
    node.parent = parent;
    if (!node.virtual) childrenChanged(parent);
  },
  removeNode(parent: HostNode, node: HostNode): void {
    const index = parent.children.indexOf(node);
    if (index < 0) return;
    parent.children.splice(index, 1);
    node.parent = null;
    if (!node.virtual) childrenChanged(parent);
  },
  getParentNode: (node: HostNode) => node.parent ?? undefined,
  getFirstChild: (node: HostNode) => node.children[0],
  // O(siblings); fine for M1, M2's C++ handles keep sibling links natively.
  getNextSibling(node: HostNode): HostNode | undefined {
    const siblings = node.parent?.children;
    return siblings?.[siblings.indexOf(node) + 1];
  },
};

function setProperty(node: HostNode, name: string, value: unknown): void {
  // __self/__source come from React's dev JSX transforms (e.g. @react-native/babel-preset); __self
  // is the global object, which native would try to convert until it runs out of memory.
  if (name === "children" || name === "ref" || name === "__self" || name === "__source") return;
  if (name === "style") return setStyle(node, value);
  if (typeof value === "function") node.handlers[name] = value as EventHandler;
  else delete node.handlers[name];
  updateNativeProp(node, name, toNativeValue(name, value));
}

function setStyle(node: HostNode, style: unknown): void {
  const next = flattenStyle(style);
  for (const key in node.style) if (!(key in next)) updateNativeProp(node, key, null);
  for (const key in next) updateNativeProp(node, key, toNativeValue(key, next[key]));
  node.style = next;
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
  if (!node.dirty) return node.shadow!;
  let shadow: ShadowNode;
  if (node.shadow === null) {
    shadow = fabric.createNode(node.tag, node.viewName, rootTag, { ...node.nativeProps }, node);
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
const roots = new Set<HostNode>();

const ROOT = "__SolidNativeRoot";
const SENTINEL = "__SolidNativeSentinel";
export const RAW_TEXT = "RCTRawText";
const TEXT_CONTAINERS = new Set(["RCTText", "RCTVirtualText"]);
