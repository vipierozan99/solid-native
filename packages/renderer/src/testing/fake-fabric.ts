import type { FabricEventHandler, FabricUIManager, MeasureCallback, MeasureInWindowCallback, MeasureLayoutCallback, RawProps, ShadowNode, SolidNativeModule } from "../binding";

/**
 * In-memory stand-in for `nativeFabricUIManager` that enforces the semantics the renderer
 * relies on: nodes are immutable once committed (sealed), clones merge partial props with
 * `null` resetting a key, and each `completeRoot` replaces the surface's tree. It counts
 * calls so tests can assert how much work a flush does.
 */
export class FakeFabric implements FabricUIManager {
  readonly calls: Record<CallName, number> = emptyCalls();
  /** Every `dispatchCommand` call, as `[tag, commandName, args]`. */
  readonly commands: [number, string, unknown[]][] = [];
  /** Every `sendAccessibilityEvent` call, as `[tag, eventType]`. */
  readonly accessibilityEvents: [number, string][] = [];
  private readonly layouts = new Map<number, Layout>();
  private readonly surfaces = new Map<number, FakeNode[]>();
  private eventHandler: FabricEventHandler | null = null;
  private renderingCallback: (() => void) | null = null;
  private inTask = false;
  private pendingRenderingUpdates = 0;

  /**
   * Stands in for the renderer's C++ module (`SolidNativeModule`) the way RN's event loop
   * runs it: inside a task (`runTask`, which every dispatched event is), rendering updates
   * wait for the task's end. Outside one there's no event loop to defer to, so it declines
   * and the renderer commits in a microtask.
   */
  readonly solidNative: SolidNativeModule = {
    setRenderingCallback: (callback) => {
      this.renderingCallback = callback;
    },
    scheduleRenderingUpdate: () => {
      if (!this.inTask) return false;
      this.pendingRenderingUpdates++;
      return true;
    },
  };

  install(): this {
    const g = globalThis as { nativeFabricUIManager?: FabricUIManager; nativeModuleProxy?: Record<string, unknown> };
    g.nativeFabricUIManager = this;
    // Other fakes (RNGH's, @vipierozan99/solid-native-gestures/testing) stay installed.
    g.nativeModuleProxy = { ...g.nativeModuleProxy, SolidNative: this.solidNative };
    return this;
  }

  /**
   * Runs `work` as one event-loop task, then its "update the rendering" step: the rendering
   * updates it scheduled, so the renderer's commit. Microtasks don't run in between, unlike
   * on device; await them inside `work` if a test needs them. Nested calls join the outer task.
   */
  runTask(work: () => void): void {
    if (this.inTask) return work();
    this.inTask = true;
    try {
      work();
    } finally {
      this.inTask = false;
    }
    for (; this.pendingRenderingUpdates > 0; this.pendingRenderingUpdates--) this.renderingCallback?.();
    this.onTaskEnd?.();
  }

  /** Called after each task and its commits: what native does once it has mounted them. */
  onTaskEnd?: () => void;

  /** Committed children of a surface, or `undefined` if it never committed: what `render` put there. */
  surface(rootTag: number): FakeNode[] | undefined {
    return this.surfaces.get(rootTag);
  }

  /**
   * The app's committed nodes: the surface's, below the wrapper every surface renders inside
   * (`setSurfaceWrapper`: RNGH's root view and its gesture host), or `undefined` if it never
   * committed. What a test of the app's own tree reads; `surface` has the wrapper.
   */
  root(rootTag: number): FakeNode[] | undefined {
    let nodes: readonly FakeNode[] | undefined = this.surfaces.get(rootTag);
    for (const wrapper of SURFACE_WRAPPER) {
      if (nodes?.length !== 1 || nodes[0]!.viewName !== wrapper) break;
      nodes = nodes[0]!.children;
    }
    return nodes as FakeNode[] | undefined;
  }

  /** Readable snapshot of the app's nodes (`root`): raw text collapses to strings. */
  toJSON(rootTag: number): JSONNode[] {
    return (this.root(rootTag) ?? []).map(toJSON);
  }

  /** Every committed node matching `predicate`, depth-first. */
  findAll(rootTag: number, predicate: (node: FakeNode) => boolean): FakeNode[] {
    const found: FakeNode[] = [];
    const visit = (node: FakeNode) => {
      if (predicate(node)) found.push(node);
      node.children.forEach(visit);
    };
    (this.surfaces.get(rootTag) ?? []).forEach(visit);
    return found;
  }

  findByTestID(rootTag: number, testID: string): FakeNode {
    const [node] = this.findAll(rootTag, (n) => n.props.testID === testID);
    if (!node) throw new Error(`No committed node with testID "${testID}"`);
    return node;
  }

  /** Simulates native dispatching an event through the node's EventEmitter, as its own task (`runTask`). */
  dispatchEvent(target: FakeNode, type: string, payload: Record<string, unknown> = {}): void {
    const handler = this.eventHandler;
    if (!handler) throw new Error("No event handler registered");
    this.runTask(() => handler(target.instanceHandle, type, { ...payload, target: target.tag }));
  }

  /**
   * Simulates a touch on `target` at page coordinates `point` (default: 0,0). Like Fabric,
   * `touches` lists the touches still down, so it's empty on end and cancel.
   */
  touch(target: FakeNode, phase: "Start" | "Move" | "End" | "Cancel", point: { pageX: number; pageY: number } = { pageX: 0, pageY: 0 }): void {
    const touch = { identifier: 0, locationX: point.pageX, locationY: point.pageY, target: target.tag, timestamp: Date.now(), ...point };
    const down = phase === "Start" || phase === "Move";
    this.dispatchEvent(target, `topTouch${phase}`, { ...touch, touches: down ? [touch] : [], changedTouches: [touch] });
  }

  /** Layout that `measure` reports for `node`'s tag; unset nodes measure as all zeros. */
  setLayout(node: FakeNode, layout: Layout): void {
    this.layouts.set(node.tag, layout);
  }

  resetCalls(): void {
    Object.assign(this.calls, emptyCalls());
  }

  // --- FabricUIManager ---

  createNode(tag: number, viewName: string, rootTag: number, props: RawProps, instanceHandle: object): ShadowNode {
    this.calls.createNode++;
    return wrap(new FakeNode(tag, viewName, rootTag, mergeProps({}, props), [], instanceHandle));
  }

  cloneNodeWithNewChildren(node: ShadowNode, children: ShadowNode[] = []): ShadowNode {
    this.calls.cloneNodeWithNewChildren++;
    const source = unwrap(node);
    return wrap(source.clone(source.props, children.map(unwrap)));
  }

  cloneNodeWithNewProps(node: ShadowNode, props: RawProps): ShadowNode {
    this.calls.cloneNodeWithNewProps++;
    const source = unwrap(node);
    return wrap(source.clone(mergeProps(source.props, props), source.children));
  }

  cloneNodeWithNewChildrenAndProps(node: ShadowNode, children: ShadowNode[], props: RawProps): ShadowNode {
    this.calls.cloneNodeWithNewChildrenAndProps++;
    const source = unwrap(node);
    return wrap(source.clone(mergeProps(source.props, props), children.map(unwrap)));
  }

  appendChild(parent: ShadowNode, child: ShadowNode): void {
    this.calls.appendChild++;
    const node = unwrap(parent);
    if (node.sealed) throw new Error(`appendChild on sealed node ${node.viewName}#${node.tag}`);
    (node.children as FakeNode[]).push(unwrap(child));
  }

  completeRoot(rootTag: number, children: ShadowNode[]): void {
    this.calls.completeRoot++;
    const nodes = children.map(unwrap);
    const seen = new Set<number>();
    const seal = (node: FakeNode) => {
      // A tag appearing twice means a node was mounted in two places.
      if (seen.has(node.tag)) throw new Error(`Node ${node.viewName}#${node.tag} committed twice`);
      seen.add(node.tag);
      node.sealed = true;
      node.children.forEach(seal);
    };
    nodes.forEach(seal);
    this.surfaces.set(rootTag, nodes);
  }

  registerEventHandler(handler: FabricEventHandler): void {
    this.eventHandler = handler;
  }

  /** Like Fabric, measures in the committed tree: a node that isn't in it measures as zeros. */
  measure(node: ShadowNode, callback: MeasureCallback): void {
    const tag = unwrap(node).tag;
    const committed = [...this.surfaces.keys()].some((root) => this.findAll(root, (n) => n.tag === tag).length > 0);
    const { x, y, width, height, pageX, pageY } = (committed && this.layouts.get(tag)) || ZERO_LAYOUT;
    callback(x, y, width, height, pageX, pageY);
  }

  /** From the layout `setLayout` gave: its page position (the window's, on device). */
  measureInWindow(node: ShadowNode, callback: MeasureInWindowCallback): void {
    this.measure(node, (_x, _y, width, height, pageX, pageY) => callback(pageX, pageY, width, height));
  }

  /** Page positions' difference; fails unless both are committed and `relativeTo` is an ancestor, as Fabric's. */
  measureLayout(node: ShadowNode, relativeTo: ShadowNode, onFail: () => void, onSuccess: MeasureLayoutCallback): void {
    const tag = unwrap(node).tag;
    const ancestor = unwrap(relativeTo).tag;
    const inside = [...this.surfaces.keys()].some((root) => this.findAll(root, (n) => n.tag === ancestor && contains(n, tag)).length > 0);
    if (!inside) return onFail();
    const at = this.layouts.get(tag) ?? ZERO_LAYOUT;
    const base = this.layouts.get(ancestor) ?? ZERO_LAYOUT;
    onSuccess(at.pageX - base.pageX, at.pageY - base.pageY, at.width, at.height);
  }

  dispatchCommand(node: ShadowNode, commandName: string, args: unknown[]): void {
    this.commands.push([unwrap(node).tag, commandName, args]);
    this.onCommand?.(unwrap(node), commandName, args);
  }

  /** Called with each command: what native does about it (a TextInput's `blur` sends `topBlur`). */
  onCommand?: (node: FakeNode, commandName: string, args: unknown[]) => void;

  /** Whether a task (`runTask`) is running: native's answer to a command comes after it. */
  get busy(): boolean {
    return this.inTask;
  }

  sendAccessibilityEvent(node: ShadowNode, eventType: string): void {
    this.accessibilityEvents.push([unwrap(node).tag, eventType]);
  }
}

export class FakeNode {
  sealed = false;

  constructor(
    readonly tag: number,
    readonly viewName: string,
    readonly rootTag: number,
    readonly props: Readonly<RawProps>,
    readonly children: readonly FakeNode[],
    readonly instanceHandle: object,
  ) {}

  clone(props: RawProps, children: readonly FakeNode[]): FakeNode {
    return new FakeNode(this.tag, this.viewName, this.rootTag, props, [...children], this.instanceHandle);
  }
}

export interface Layout {
  x: number;
  y: number;
  width: number;
  height: number;
  pageX: number;
  pageY: number;
}

const ZERO_LAYOUT: Layout = { x: 0, y: 0, width: 0, height: 0, pageX: 0, pageY: 0 };

export type JSONNode = string | { type: string; props: RawProps; children: JSONNode[] };

/** What @vipierozan99/solid-native-gestures' surface wrapper commits around the app: the root view, then its gesture host. */
const SURFACE_WRAPPER = ["RNGestureHandlerRootView", "RNGestureHandlerDetector"];

function toJSON(node: FakeNode): JSONNode {
  if (node.viewName === "RCTRawText") return String(node.props.text);
  return { type: node.viewName, props: { ...node.props }, children: node.children.map(toJSON) };
}

function mergeProps(base: Readonly<RawProps>, update: RawProps): RawProps {
  const props = { ...base };
  for (const key in update) {
    if (update[key] === null) delete props[key];
    else props[key] = update[key];
  }
  return Object.freeze(props);
}

// ShadowNode is opaque to the renderer; these casts are the only place that knows it's a FakeNode.
const wrap = (node: FakeNode) => node as unknown as ShadowNode;
const unwrap = (node: ShadowNode) => node as unknown as FakeNode;

type CallName = Exclude<keyof FabricUIManager, "registerEventHandler" | "measure" | "measureInWindow" | "measureLayout" | "dispatchCommand" | "sendAccessibilityEvent">;

function emptyCalls(): Record<CallName, number> {
  return {
    createNode: 0,
    cloneNodeWithNewChildren: 0,
    cloneNodeWithNewProps: 0,
    cloneNodeWithNewChildrenAndProps: 0,
    appendChild: 0,
    completeRoot: 0,
  };
}

/** Whether `tag` is `node` or below it. */
function contains(node: FakeNode, tag: number): boolean {
  return node.tag === tag || node.children.some((child) => contains(child, tag));
}
