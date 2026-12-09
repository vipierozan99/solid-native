import { createRoot as createOwnerRoot, flush, getOwner, runWithOwner, type Owner } from "solid-js";
import { getFabric, getSolidNative, type FabricUIManager, type MeasureCallback, type MeasureInWindowCallback, type MeasureLayoutCallback, type RawProps, type ShadowNode, type SolidNativeModule } from "./binding";
import { flattenStyle, toNativeStyleValue, toNativeValue } from "./props";
import { ariaState, isAriaProp, isAriaTarget, setAria, type AriaState } from "./aria";
import { devWarn, isHandler, setFallbackSubject } from "./diagnostics";
import type { DiagnosticSubject } from "solid-js";
import { checkStyleKey } from "./style-keys";

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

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
  /** Function props by name, looked up at event dispatch; native only sees `true`. @internal */
  readonly handlers: Record<string, EventHandler> = {};
  /** Full current native props (flattened, processed); what `createNode` gets. @internal */
  readonly nativeProps: RawProps = {};
  /** Native props changed since the last commit, `null` meaning reset. @internal */
  pendingProps: RawProps | null = null;
  /** @internal */
  childrenChanged = false;
  /** This node or a descendant changed since the last commit; set on every ancestor up to the root. @internal */
  dirty: boolean;
  /** Last ShadowNode built for this node; `null` until its first commit. @internal */
  shadow: ShadowNode | null = null;
  /** The surface (root tag) its ShadowNode was created in, which Fabric fixes for its lifetime. @internal */
  surface = -1;
  /** The effective style (flattened): `userStyle` with the transition layers over it. @internal */
  style: Record<string, unknown> = {};
  /** The `style` prop, flattened. @internal */
  userStyle: Record<string, unknown> = {};
  /**
   * Styles transitions lay over `userStyle` (docs/transitions.md), each changed only by its
   * writer: `enter` and `exit` by the node's entering and exiting animations, `hide` by a
   * transition that hides a view another flies in place of (`setTransitionStyle`). Later layers
   * win; `null` when there are none.
   * @internal
   */
  layers: TransitionLayers | null = null;
  /**
   * Style keys owned by the UI thread (see {@link setUIPropsHandler}): once a key has held a
   * UI value, its later values go to the handler too, never to the JS commit.
   * @internal
   */
  uiKeys: Set<string> | null = null;
  /** Its aria props and the native props they stand for, once it has had one (aria.ts). @internal */
  aria: AriaState | null = null;
  /** How many children its ShadowNode has (`build`). @internal */
  shadowChildCount = 0;
  /** The UI-thread event handler props (`onScrollUI`, ...) it has had. @internal */
  uiEvents: Set<string> | null = null;
  /** The reactive owner the node was created under: its lifetime, for UI-thread bindings. @internal */
  owner: Owner | null = null;
  // Presence (docs/transitions.md, Presence). A node is, in order:
  //   unbuilt (`shadow` null) → held (`held`: its parent waits for exits, presenceMode "wait")
  //   → built (`shadow` set; `entered` once its entering ran) → exiting (`ghost`: removed by
  //   Solid, mounted until its exit calls `done`) → detached (no `parent`).
  // A node removed while unbuilt, or with no exit, goes straight to detached. Solid never sees a
  // ghost: the sibling walks skip it.
  /** Runs when Solid removes the node, which stays mounted until it calls `done` (docs/transitions.md). @internal */
  exiting: ExitHandler | null = null;
  /** Runs when the node is first inserted, before its first commit (docs/transitions.md). @internal */
  entering: EnterHandler | null = null;
  /** Its entering has run (once per node). @internal */
  entered = false;
  /** Removed by Solid, still mounted while its exit runs. Solid never sees it again. @internal */
  ghost = false;
  /**
   * How removed children with an exit and inserted ones share the parent (the `presenceMode`
   * prop; docs/transitions.md, Presence): `popLayout` (default) pins exits out of the layout at
   * once; `sync` keeps them in the layout until they end; `wait` also holds new children back
   * until every exit has ended.
   * @internal
   */
  presenceMode: PresenceMode = "popLayout";
  /** Inserted while its parent waits for exits (`presenceMode: "wait"`): not built until they end. @internal */
  held = false;
  /** Surface roots only: the transition overlay, built after the root's children (see {@link surfaceOverlays}). @internal */
  overlay: HostNode | null = null;
  /** `whenCreated` callbacks waiting for the node's `createNode`. @internal */
  onCreated: ((shadow: ShadowNode) => void)[] | null = null;
  /**
   * Frozen (`setFrozen`): changes in its subtree wait here, and native keeps what it last had,
   * until it's unfrozen. `dirty` on it means changes are waiting.
   * @internal
   */
  frozen = false;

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
   * Where it is in its window: `callback(x, y, width, height)`, in dp (RN's `measureInWindow`).
   * As `measure`: pending changes are committed first, and a node not in a surface gets no call.
   */
  measureInWindow(callback: MeasureInWindowCallback): void {
    flush();
    if (scheduled) commit();
    if (this.shadow && this.isAttached) getFabric().measureInWindow(this.shadow, callback);
  }

  /**
   * Where it is relative to `relativeTo`, one of its ancestors (a ScrollView's content, to scroll
   * to it): `onSuccess(left, top, width, height)`, else `onFail` (RN's `measureLayout`).
   */
  measureLayout(relativeTo: HostNode, onSuccess: MeasureLayoutCallback, onFail?: () => void): void {
    flush();
    if (scheduled) commit();
    if (this.shadow && this.isAttached && relativeTo.shadow && relativeTo.isAttached) {
      getFabric().measureLayout(this.shadow, relativeTo.shadow, () => onFail?.(), onSuccess);
    } else {
      onFail?.();
    }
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

  /**
   * Sends an accessibility event from its view (RN's `AccessibilityInfo.sendAccessibilityEvent`):
   * `focus` moves the screen reader's focus to it. Commits pending changes first, as `dispatchCommand`.
   */
  sendAccessibilityEvent(eventType: "click" | "focus" | "viewHoverEnter" | "windowStateChange"): void {
    flush();
    if (scheduled) commit();
    if (this.shadow && this.isAttached) getFabric().sendAccessibilityEvent(this.shadow, eventType);
  }

  /**
   * Its last committed layout, now, without committing: `null` if it has none. For reading
   * where a node was before the pending changes (shared transitions).
   */
  measureCommitted(): LayoutRect | null {
    let rect: LayoutRect | null = null;
    if (this.shadow && this.isAttached) {
      getFabric().measure(this.shadow, (x, y, width, height, pageX, pageY) => {
        rect = { x, y, width, height, pageX, pageY };
      });
    }
    return rect;
  }

  /**
   * Whether Solid has removed it: it isn't in a surface's tree, or it's in an exiting ghost.
   * Native may still have its view (a popped screen's, kept for its exit; a ghost), but it gets
   * no events: its owner is disposed, as a React host view's is once unmounted.
   */
  get removed(): boolean {
    let node: HostNode = this;
    for (;;) {
      if (node.ghost) return true;
      if (!node.parent) return node.viewName !== ROOT;
      node = node.parent;
    }
  }

  /** Whether the node is in a surface's tree (it may not be committed yet). */
  get isAttached(): boolean {
    let node: HostNode = this;
    while (node.parent) node = node.parent;
    return node.viewName === ROOT;
  }
}

export type PresenceMode = "popLayout" | "sync" | "wait";

/** See {@link HostNode.layers}. */
export interface TransitionLayers {
  enter?: Record<string, unknown>;
  exit?: Record<string, unknown>;
  hide?: Record<string, unknown>;
}

/**
 * Each surface's transition overlay, made on first use: a view over the whole surface, always
 * its last child, that draws above everything and takes no touches. Native layout transitions
 * lift views flying across parents into it (@vipierozan99/solid-native-animated).
 */
export function surfaceOverlays(): HostNode[] {
  return [...roots].map(overlayOf);
}

function overlayOf(root: HostNode): HostNode {
  if (!root.overlay) {
    const overlay = new HostNode("RCTView");
    setProperty(overlay, "style", { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 });
    setProperty(overlay, "pointerEvents", "none");
    setProperty(overlay, "collapsable", false);
    // How native's mount pipeline knows it (cpp/MountPipeline.h, `kOverlayNativeId`).
    setProperty(overlay, "nativeID", "__solidTransitionOverlay");
    overlay.parent = root;
    root.overlay = overlay;
    childrenChanged(root);
  }
  return root.overlay;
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
  if (beforeCommitCallbacks.length > 0) {
    for (const callback of beforeCommitCallbacks.splice(0)) callback();
  }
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
 * Runs `callback` right before the next commit is built, while the last commit is still what
 * `measureCommitted` reads. It may change the tree: the changes go in that commit.
 */
export function beforeCommit(callback: () => void): void {
  beforeCommitCallbacks.push(callback);
  if (!scheduled) {
    scheduled = true;
    scheduleCommit();
  }
}

/**
 * Runs `callback` with `node`'s ShadowNode once the node exists natively: now if it does, else
 * right after `createNode` in the commit that makes it, before that commit completes. For native
 * state a package keeps by the node's ShadowNodeFamily (layout transitions,
 * @vipierozan99/solid-native-animated), which every later clone shares.
 * @internal
 */
export function whenCreated(node: HostNode, callback: (shadow: ShadowNode) => void): void {
  if (node.shadow) callback(node.shadow);
  else (node.onCreated ??= []).push(callback);
}

/**
 * Handles prop `name` instead of sending it to native: for props a package implements, such
 * as `layout` and `sharedTransitionTag` (@vipierozan99/solid-native-animated). `value` is `undefined` when
 * the prop is removed.
 */
export function registerPropHandler(name: string, handler: PropHandler): void {
  propHandlers.set(name, handler);
  // The package can load after nodes using the prop were made: Metro's inline requires run a
  // module at its first use, which can be a later screen. Those values went to native; hand
  // them over, parents first.
  const visit = (node: HostNode): void => {
    let value: unknown;
    if (name in node.handlers) {
      value = node.handlers[name];
      delete node.handlers[name];
    } else if (name in node.nativeProps) value = node.nativeProps[name];
    if (value !== undefined) {
      updateNativeProp(node, name, null);
      handler(node, value);
    }
    for (const child of node.children) visit(child);
  };
  for (const root of roots) visit(root);
}

export type PropHandler = (node: HostNode, value: unknown) => void;

/**
 * Runs `callback` right after the next commit, in the same rendering update, and makes sure
 * there is one even if nothing in the tree changes. Values handed to the UI thread must be
 * delivered there to mount with the commit they belong to (architecture §9.1,
 * docs/animated.md, "Same frame"). With `force` false it waits for a commit something
 * else asks for, and doesn't ask for one.
 */
export function afterCommit(callback: () => void, force = true): void {
  afterCommitCallbacks.push(callback);
  if (force && !scheduled) {
    scheduled = true;
    scheduleCommit();
  }
}

/**
 * Lets a package that drives props from the UI thread (`@vipierozan99/solid-native-animated`) take over
 * style keys whose values live there. Values the handler recognizes never reach the JS
 * commit; neither do later values of the same key on the same node, because the UI thread's
 * record of the key would override them in every commit.
 */
export interface UIPropsHandler {
  /** Whether a style value or prop holds UI values (at any depth, e.g. inside `transform`). */
  isUIValue(value: unknown): boolean;
  /** Runs worklets on the UI runtime, for components that keep state there (core's TextInput). */
  thread?: UIThread;
  /**
   * The node's UI-owned style keys and props that changed: their new values, processed like
   * native props unless they hold UI values, and `null` for a key that was removed.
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

/** Whether `value` is a UI-thread value (`@vipierozan99/solid-native-animated`'s), for the devtools. */
export function isUIValue(value: unknown): boolean {
  return uiHandler !== null && uiHandler.isUIValue(value);
}

/** The UI runtime, as a component reaches it (see {@link uiThread}). */
export interface UIThread {
  /** Runs `fn`, a worklet, on the UI runtime now and returns its result: JS waits for the runtime's lock. */
  runSync<A extends unknown[], R>(fn: (...args: A) => R, args: A): R;
  /** Runs `fn`, a worklet, on the UI runtime later (on Android, a main-thread task). */
  runAsync<A extends unknown[], R>(fn: (...args: A) => R, args: A): Promise<R>;
}

/** The UI runtime, when a package provides one (`@vipierozan99/solid-native-animated`), else null. */
export function uiThread(): UIThread | null {
  return uiHandler?.thread ?? null;
}

/**
 * Turns on a native event that has no JS handler (`onSelectionChange` on a text input): for a
 * UI-thread handler that needs native to send it. With `false`, off again.
 */
export function enableNativeEvent(node: HostNode, name: string, on: boolean): void {
  if (typeof node.handlers[name] === "function") return;
  updateNativeProp(node, name, on ? true : null);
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
    if (parent.presenceMode === "wait" && !node.shadow && !node.virtual && parent.children.some((child) => child.ghost)) {
      node.held = true;
    }
    if (!node.virtual) {
      childrenChanged(parent);
      devtoolsHook?.inserted(parent, node);
    }
    if (node.entering && !node.entered && !node.shadow) {
      // Solid inserts a replacement before it removes what it replaces: whether it waits for an
      // exit is known at the commit.
      if (parent.presenceMode === "wait") beforeCommit(() => !node.held && !node.entered && startEnter(node));
      else startEnter(node);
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

/** Dev: a warning raised while a node's props are written points at the component that made it. */
function withNodeSubject(node: HostNode, write: () => void): void {
  const previous = setFallbackSubject(node.owner as DiagnosticSubject | null);
  try {
    write();
  } finally {
    setFallbackSubject(previous);
  }
}

function setProperty(node: HostNode, name: string, value: unknown): void {
  if (dev) withNodeSubject(node, () => setPropertyNow(node, name, value));
  else setPropertyNow(node, name, value);
}

function setPropertyNow(node: HostNode, name: string, value: unknown): void {
  // __self/__source come from React's dev JSX transforms (e.g. @react-native/babel-preset); __self
  // is the global object, which native would try to convert until it runs out of memory.
  if (name === "children" || name === "ref" || name === "__self" || name === "__source") return;
  if (isAriaProp(name) || (node.aria && isAriaTarget(name))) {
    node.aria ??= ariaState(node.nativeProps);
    return setAria(node.aria, name, value, (target, resolved) => setNativeProperty(node, target, resolved));
  }
  setNativeProperty(node, name, value);
}

/** `setProperty` past the aliases (aria.ts). */
function setNativeProperty(node: HostNode, name: string, value: unknown): void {
  if (name === "style") {
    node.userStyle = flattenStyle(value);
    return applyStyle(node);
  }
  if (name === "exiting") {
    node.exiting = typeof value === "function" ? (value as ExitHandler) : null;
    return;
  }
  if (name === "presenceMode") {
    node.presenceMode = value === "sync" || value === "wait" ? value : "popLayout";
    return;
  }
  if (name === "entering") {
    node.entering = typeof value === "function" ? (value as EnterHandler) : null;
    return;
  }
  const propHandler = propHandlers.get(name);
  if (propHandler) return propHandler(node, value ?? undefined);
  if (uiHandler?.event && uiEventType(name)) {
    (node.uiEvents ??= new Set()).add(name);
    return uiHandler.event(node, name, value ?? null);
  }
  // A prop that holds UI values (an SVG's `strokeDashoffset`): the UI thread owns it, like a
  // style key (Reanimated's `useAnimatedProps`). Later values of it go there too.
  if (uiHandler !== null && (node.uiKeys?.has(name) || uiHandler.isUIValue(value))) return setUIProp(node, name, value);
  if (typeof value === "function") node.handlers[name] = value as EventHandler;
  else {
    delete node.handlers[name];
    // An event prop (`onLayout`, not `onTintColor`) given something to call that isn't.
    if (value != null && HANDLER_PROP.test(name)) isHandler(name, value);
  }
  // A JS handler for an event a UI handler also takes: the UI side decides whether JS sees it.
  if (node.uiEvents?.has(`${name}UI`)) uiHandler?.jsHandlerChanged?.(node, `${name}UI`);
  updateNativeProp(node, name, toNativeValue(name, value, node.viewName));
  devtoolsHook?.propChanged(node);
}

const HANDLER_PROP = /^on[A-Z](?!.*Color$)/;

function setUIProp(node: HostNode, name: string, value: unknown): void {
  const isUI = uiHandler!.isUIValue(value);
  if (!node.uiKeys) {
    node.uiKeys = new Set();
    // As for UI style keys: the UI thread writes to the view, so it mustn't be flattened away.
    if (!("collapsable" in node.nativeProps)) updateNativeProp(node, "collapsable", false);
  }
  node.uiKeys.add(name);
  // A value JS committed before is the UI thread's now.
  if (name in node.nativeProps) updateNativeProp(node, name, null);
  uiHandler!.update(node, { [name]: value == null ? null : isUI ? value : toNativeValue(name, value, node.viewName) });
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

/** A node's layout as `measure` reports it: `x`, `y` relative to its parent, `pageX`, `pageY` to the surface. */
export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
  pageX: number;
  pageY: number;
}

/** What an exit handler gets (docs/transitions.md). */
export interface ExitContext {
  readonly node: HostNode;
  /** The node's last committed frame, relative to its parent. */
  readonly frame: { x: number; y: number; width: number; height: number };
  /** Its style when it was removed (flattened), before it was pinned. */
  readonly style: Readonly<Record<string, unknown>>;
  /** Sets style on the ghost, over its last style and the absolute position that pins it. */
  setStyle(style: Record<string, unknown>): void;
  /** Unmounts the ghost. */
  done(): void;
}
export type ExitHandler = (exit: ExitContext) => void;

/** What an entering handler gets (docs/transitions.md). */
export interface EnterContext {
  readonly node: HostNode;
  /** Its style (flattened), which the entering style is laid over. */
  readonly style: Readonly<Record<string, unknown>>;
  /** Lays `style` over the node's own until `done`; a `transform` goes before the node's own. */
  setStyle(style: Record<string, unknown>): void;
  /** Removes the entering style: the node's own shows again. */
  done(): void;
}
export type EnterHandler = (enter: EnterContext) => void;

/**
 * Runs a node's entering handler, at its first insertion, under the node's owner, so the UI
 * values it makes live as long as the node. Synchronously: what it sets goes in the node's
 * first commit, so nothing shows before it.
 */
function startEnter(node: HostNode): void {
  node.entered = true;
  let finished = false;
  const enter: EnterContext = {
    node,
    style: node.userStyle,
    setStyle(style) {
      // An exit takes over from it: the node's own style is where the exit starts.
      if (finished || node.ghost) return;
      setLayer(node, "enter", flattenStyle(style));
    },
    done() {
      if (finished) return;
      finished = true;
      if (!node.ghost) setLayer(node, "enter", null);
    },
  };
  const run = () => node.entering!(enter);
  if (node.owner) runWithOwner(node.owner, run);
  else run();
}

/**
 * An exit (docs/transitions.md, decision 10): keeps a node Solid removed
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
  const mode = parent.presenceMode;
  const style = node.userStyle;
  if (mode === "popLayout") {
    const base: Record<string, unknown> = {};
    for (const key in style) if (!key.startsWith("margin")) base[key] = style[key];
    const pin = { position: "absolute", left: frame.x, top: frame.y, width: frame.width, height: frame.height, margin: 0 };
    node.userStyle = { ...base, ...pin };
  } else if (mode === "wait") {
    // New children (inserted in this flush, not built yet) wait until every exit has ended.
    for (const child of parent.children) {
      if (!child.shadow && !child.ghost && !child.virtual && !child.held) child.held = true;
    }
  }
  // An entering animation still running stops with its owner; the exit starts from the node's own style.
  if (node.layers) node.layers.enter = undefined;
  applyStyle(node);
  // The node's owner is disposed (or about to be, in this flush): UI-thread bindings the exit
  // makes on the ghost live under an owner of their own, made with the handler's run below
  // (Solid doesn't allow making one here, in its render effect), until `done`.
  let disposeOwner: (() => void) | undefined;
  let finished = false;
  const exit: ExitContext = {
    node,
    frame,
    style,
    setStyle: (next) => {
      if (finished) return;
      setLayer(node, "exit", flattenStyle(next));
    },
    done: () => {
      if (finished) return;
      finished = true;
      node.ghost = false;
      const from = node.parent;
      if (from) {
        detach(from, node);
        if (from.presenceMode === "wait") release(from);
      }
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

/** Builds the children a parent held back (`presenceMode: "wait"`) once its last exit has ended. */
function release(parent: HostNode): void {
  if (parent.children.some((child) => child.ghost)) return;
  let any = false;
  for (const child of parent.children) {
    if (!child.held) continue;
    child.held = false;
    any = true;
    if (child.entering && !child.entered) startEnter(child);
  }
  if (any) childrenChanged(parent);
}

/**
 * Lays `style` over the node's own and over any entering or exiting style, in a layer of its own
 * (`null` takes it off). For transitions that change a view that isn't the one entering or
 * exiting, such as hiding a shared view whose counterpart flies in its place.
 */
export function setTransitionStyle(node: HostNode, style: Record<string, unknown> | null): void {
  setLayer(node, "hide", style ? flattenStyle(style) : null);
}

function setLayer(node: HostNode, layer: keyof TransitionLayers, style: Record<string, unknown> | null): void {
  if (style) (node.layers ??= {})[layer] = style;
  else if (node.layers) node.layers[layer] = undefined;
  applyStyle(node);
}

const LAYERS = ["enter", "exit", "hide"] as const;

/**
 * Sends the node's effective style: its own, with the transition layers over it in order. A
 * layer's `transform` goes before the node's own (and a later layer's before an earlier one's).
 */
function applyStyle(node: HostNode): void {
  const layers = node.layers;
  if (!layers || (!layers.enter && !layers.exit && !layers.hide)) return setStyle(node, node.userStyle);
  const style = { ...node.userStyle };
  let transform = Array.isArray(node.userStyle.transform) ? (node.userStyle.transform as unknown[]) : undefined;
  for (const name of LAYERS) {
    const layer = layers[name];
    if (!layer) continue;
    Object.assign(style, layer);
    if (Array.isArray(layer.transform)) transform = transform ? [...layer.transform, ...transform] : layer.transform;
    else if ("transform" in layer) transform = undefined; // not a list: it replaces what's under it
  }
  if (transform) style.transform = transform;
  setStyle(node, style);
}

function setStyle(node: HostNode, next: Record<string, unknown>): void {
  if (dev) withNodeSubject(node, () => setStyleNow(node, next));
  else setStyleNow(node, next);
}

function setStyleNow(node: HostNode, next: Record<string, unknown>): void {
  let ui: Record<string, unknown> | undefined;
  for (const key in node.style) {
    if (key in next) continue;
    if (node.uiKeys?.has(key)) (ui ??= {})[key] = null;
    else updateNativeProp(node, key, null);
  }
  for (const key in next) {
    const value = next[key];
    if (dev && !(key in node.style)) checkStyleKey(key);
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
      if (value !== node.style[key]) (ui ??= {})[key] = isUI ? value : toNativeStyleValue(key, value);
    } else {
      // Unchanged since the last style: skip the conversion. A converter returns a new object
      // (boxShadow, transform...), which the native-prop diff below would see as a change.
      if (value === node.style[key]) continue;
      if (typeof value === "function") warnStyleFunction(key);
      if (dev && key in node.style) trackFrameChanges(node, key);
      updateNativeProp(node, key, toNativeStyleValue(key, value));
    }
  }
  node.style = next;
  if (ui) uiHandler?.update(node, ui);
  devtoolsHook?.propChanged(node);
}

/** Changes of a style key from JS, frame after frame, per node (dev). */
const frameRuns = new WeakMap<HostNode, Map<string, { last: number; frames: number }>>();
/** Frames in a row (about a second at 60 Hz) before a style key changed from JS on each is reported. */
export const EVERY_FRAME_RUN = 60;
/** Changes further apart than this are separate runs: not an animation. */
const FRAME_GAP_MS = 50;
/** Changes closer than this are in one frame. */
const SAME_FRAME_MS = 4;

/**
 * Dev: a style key that changes from JS on each frame for a second is an animation driven by a
 * signal. Each step goes through JS and a commit; on the UI thread it wouldn't wait on JS.
 */
function trackFrameChanges(node: HostNode, key: string): void {
  const now = performance.now();
  let runs = frameRuns.get(node);
  if (!runs) frameRuns.set(node, (runs = new Map()));
  const run = runs.get(key);
  if (!run || now - run.last > FRAME_GAP_MS) {
    runs.set(key, { last: now, frames: 1 });
    return;
  }
  if (now - run.last < SAME_FRAME_MS) return;
  run.last = now;
  if (++run.frames !== EVERY_FRAME_RUN) return;
  devWarn(
    "SN_PROP_EVERY_FRAME",
    `style.${key} of a ${node.viewName} changed from JS on each of ${EVERY_FRAME_RUN} frames in a row: an animation driven by a signal. ` +
      "Each step waits on JS and a commit, and drops frames when JS is busy. A UI value runs it on the UI thread: " +
      "createUIMemo, withTiming or withSpring from @vipierozan99/solid-native-animated (docs/animated.md).",
    { key: `${node.viewName}.${key}`, severity: "info" },
  );
}

/** A function as a style value that isn't a UI value: a JS signal passed unread, most likely. */
function warnStyleFunction(key: string): void {
  devWarn(
    "SN_STYLE_FUNCTION",
    `style.${key} is a function that isn't a UI value. Read a signal where it's used (\`${key}: value()\`); ` +
      "a function is only a style value when it's a UI value from @vipierozan99/solid-native-animated (docs/styling.md).",
    { key },
  );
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
  // Stopping at the first dirty ancestor keeps marking amortized O(1) per flush. A frozen node
  // (built: an unbuilt one is built anyway) keeps its subtree's changes: nothing above it is
  // marked, so the commit leaves the subtree as native has it.
  for (let n: HostNode | null = node; n && !n.dirty; n = n.parent) {
    n.dirty = true;
    if (n.frozen && n.shadow) return;
  }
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
  if (root.overlay) children.push(build(root.overlay, root.rootTag!, fabric));
  const built = commitObserver ? performance.now() : 0;
  fabric.completeRoot(root.rootTag!, children);
  root.dirty = false;
  root.childrenChanged = false;
  commitObserver?.({ rootTag: root.rootTag!, start, built, end: performance.now(), created, cloned });
}

function build(node: HostNode, rootTag: number, fabric: FabricUIManager): ShadowNode {
  if (node.shadow !== null && node.surface !== rootTag) {
    // A move within a surface keeps the node's native view (cpp/MountRewrites.h, `keepMovedViews`); one to another
    // surface would need a new ShadowNode and tag for the whole subtree, and UI-thread bindings
    // moved to them. Nothing does that yet.
    throw new Error(
      `Solid Native: ${node.viewName}#${node.tag} was moved from surface ${node.surface} to surface ${rootTag}. ` +
        "Moving nodes between surfaces isn't supported: create new ones.",
    );
  }
  if (!node.dirty) return node.shadow!;
  // Its changes wait until it's unfrozen (setFrozen).
  if (node.frozen && node.shadow) return node.shadow;
  let shadow: ShadowNode;
  if (node.shadow === null) {
    shadow = fabric.createNode(node.tag, node.viewName, rootTag, { ...node.nativeProps }, node);
    if (node.onCreated) for (const callback of node.onCreated.splice(0)) callback(shadow);
    node.surface = rootTag;
    created++;
    let count = 0;
    for (const child of node.children) {
      if (!child.virtual && !child.held) {
        fabric.appendChild(shadow, build(child, rootTag, fabric));
        count++;
      }
    }
    node.shadowChildCount = count;
  } else {
    // A rebuilt child always has a new ShadowNode, so the parent must point at it.
    // A frozen child's waiting changes don't count: it keeps its ShadowNode.
    const newChildren = node.childrenChanged || node.children.some((c) => c.dirty && !(c.frozen && c.shadow));
    const props = node.pendingProps;
    if (newChildren || props) cloned++;
    if (newChildren) {
      const children = buildChildren(node, rootTag, fabric);
      // Yoga takes a new child list with as many children as before as clean if each child's
      // style equals the old one's at its index: rows with the same style that swap places
      // keep their old frames. Appending one by one dirties the node, as React does.
      const reordered = node.childrenChanged && children.length === node.shadowChildCount;
      const given = reordered ? [] : children;
      shadow = props
        ? fabric.cloneNodeWithNewChildrenAndProps(node.shadow, given, props)
        : fabric.cloneNodeWithNewChildren(node.shadow, given);
      if (reordered) for (const child of children) fabric.appendChild(shadow, child);
      node.shadowChildCount = children.length;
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

/**
 * Freezes or unfreezes a node's subtree (navigation's `freezeOnBlur`: a screen no one sees).
 * Frozen, what changes in it stays on the JS side: no clones, no layout, no mount, while Solid
 * keeps the node current. Unfrozen, the next commit sends all of it. UI-thread values still
 * animate it, as they go to native directly.
 */
export function setFrozen(node: HostNode, frozen: boolean): void {
  if (node.frozen === frozen) return;
  node.frozen = frozen;
  if (frozen || !node.dirty) return;
  // Changes waited under it: mark the path above it now.
  node.dirty = false;
  markDirty(node);
}

function buildChildren(node: HostNode, rootTag: number, fabric: FabricUIManager): ShadowNode[] {
  const children: ShadowNode[] = [];
  for (const child of node.children) if (!child.virtual && !child.held) children.push(build(child, rootTag, fabric));
  return children;
}

// Handlers are called with event objects built in ./events.ts.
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
const beforeCommitCallbacks: (() => void)[] = [];
const propHandlers = new Map<string, PropHandler>();
const roots = new Set<HostNode>();

/** Whether a commit is scheduled and hasn't run yet (the tests' `idle()`). */
export function commitPending(): boolean {
  return scheduled;
}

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
