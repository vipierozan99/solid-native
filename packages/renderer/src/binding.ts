/**
 * The subset of `nativeFabricUIManager` (the JSI host object installed by RN's
 * `UIManagerBinding.cpp`) that Strategy A uses. Signatures follow RN 0.88 and 0.89: clone calls
 * accept the children as a plain array (`passChildrenWhenCloningPersistedNodes`), so a
 * rebuilt parent costs one JSI call instead of one per child.
 */
export interface FabricUIManager {
  createNode(
    tag: number,
    viewName: string,
    rootTag: number,
    props: RawProps,
    instanceHandle: object,
  ): ShadowNode;
  /** Clones `node` with `children` (or none if omitted) and the same props. */
  cloneNodeWithNewChildren(node: ShadowNode, children?: ShadowNode[]): ShadowNode;
  /** Clones `node` with the same children; `props` is a partial update merged over the old props, `null` resets a key. */
  cloneNodeWithNewProps(node: ShadowNode, props: RawProps): ShadowNode;
  cloneNodeWithNewChildrenAndProps(
    node: ShadowNode,
    children: ShadowNode[],
    props: RawProps,
  ): ShadowNode;
  /** Only valid on a node that hasn't been committed yet (unsealed). */
  appendChild(parent: ShadowNode, child: ShadowNode): void;
  /** Commits a new tree for the surface; Fabric lays it out, diffs it and mounts it. */
  completeRoot(rootTag: number, children: ShadowNode[]): void;
  /** One handler per runtime; `instanceHandle` is whatever was passed to `createNode`. */
  registerEventHandler(handler: FabricEventHandler): void;
  /** Synchronous; reads the last committed layout (all zeros if the surface has none). */
  measure(node: ShadowNode, callback: MeasureCallback): void;
  /** Synchronous: where the node is in its window (the last committed layout), in dp. */
  measureInWindow(node: ShadowNode, callback: MeasureInWindowCallback): void;
  /** Synchronous: where the node is relative to `relativeTo`, an ancestor; `onFail` when it can't tell. */
  measureLayout(node: ShadowNode, relativeTo: ShadowNode, onFail: () => void, onSuccess: MeasureLayoutCallback): void;
  /** A view command (`focus`, `setTextAndSelection`, ...); native runs it at its next mount. */
  dispatchCommand(node: ShadowNode, commandName: string, args: unknown[]): void;
  /** Sends an accessibility event (`focus`, `click`, `viewHoverEnter`, `windowStateChange`) from the node's view. */
  sendAccessibilityEvent(node: ShadowNode, eventType: string): void;
}

export type MeasureCallback = (
  x: number,
  y: number,
  width: number,
  height: number,
  pageX: number,
  pageY: number,
) => void;

export type MeasureInWindowCallback = (x: number, y: number, width: number, height: number) => void;
export type MeasureLayoutCallback = (left: number, top: number, width: number, height: number) => void;

export type FabricEventHandler = (
  instanceHandle: object | null,
  type: string,
  payload: Record<string, unknown>,
) => void;

export type RawProps = Record<string, unknown>;

declare const shadowNodeBrand: unique symbol;
/** Opaque reference to an immutable C++ ShadowNode. */
export type ShadowNode = { readonly [shadowNodeBrand]: true };

const METHODS = [
  "createNode",
  "cloneNodeWithNewChildren",
  "cloneNodeWithNewProps",
  "cloneNodeWithNewChildrenAndProps",
  "appendChild",
  "completeRoot",
  "registerEventHandler",
  "measure",
  "measureInWindow",
  "measureLayout",
  "dispatchCommand",
  "sendAccessibilityEvent",
] as const satisfies readonly (keyof FabricUIManager)[];

let source: FabricUIManager | undefined;
let cached: FabricUIManager | undefined;

/**
 * The binding's methods, read once. Every property read on `nativeFabricUIManager` goes into
 * C++ (`UIManagerBinding::get`), which compares the name against each method's and creates a
 * new function: ~230 ns on the emulator, against ~14 ns for calling a function already read
 * (docs/benchmark.md, "JSI call costs"). React's Fabric renderer reads them once too.
 */
export function getFabric(): FabricUIManager {
  const fabric = (globalThis as { nativeFabricUIManager?: FabricUIManager }).nativeFabricUIManager;
  if (!fabric) {
    throw new Error(
      "nativeFabricUIManager is not installed: Solid Native requires the bridgeless (Fabric) runtime.",
    );
  }
  // Tests install a new fake per test, so the cache follows the installed object.
  if (fabric !== source) {
    const methods: Partial<Record<keyof FabricUIManager, unknown>> = {};
    for (const name of METHODS) methods[name] = fabric[name].bind(fabric);
    cached = methods as FabricUIManager;
    source = fabric;
  }
  return cached!;
}

/** The renderer's own C++ module (packages/renderer/cpp/SolidNativeModule.h); its codegen spec is specs/NativeSolidNative.ts. */
export interface SolidNativeModule {
  /** The function rendering updates call; set once per runtime. */
  setRenderingCallback(callback: () => void): void;
  /**
   * Calls the rendering callback in this task's "update the rendering" step, after its
   * microtasks and before Fabric mounts. False if it can't, so the caller must fall back.
   */
  scheduleRenderingUpdate(surfaceId: number): boolean;
}

/** `SolidNative` if the app links it (`nativeModuleProxy` is bridgeless RN's module registry); tests have none. */
export function getSolidNative(): SolidNativeModule | undefined {
  const proxy = (globalThis as { nativeModuleProxy?: Record<string, unknown> }).nativeModuleProxy;
  if (proxy !== moduleProxy) {
    moduleProxy = proxy;
    solidNative = (proxy?.SolidNative as SolidNativeModule | null | undefined) ?? undefined;
  }
  return solidNative;
}

let moduleProxy: Record<string, unknown> | undefined;
let solidNative: SolidNativeModule | undefined;
