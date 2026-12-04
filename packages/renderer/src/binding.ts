/**
 * The subset of `nativeFabricUIManager` (the JSI host object installed by RN's
 * `UIManagerBinding.cpp`) that Strategy A uses. Signatures follow RN 0.88: clone calls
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
  /** Tells native views (e.g. scroll views) that JS owns the touch, so they don't steal it. */
  setIsJSResponder(node: ShadowNode, isJSResponder: boolean, blockNativeResponder: boolean): void;
}

export type MeasureCallback = (
  x: number,
  y: number,
  width: number,
  height: number,
  pageX: number,
  pageY: number,
) => void;

export type FabricEventHandler = (
  instanceHandle: object | null,
  type: string,
  payload: Record<string, unknown>,
) => void;

export type RawProps = Record<string, unknown>;

declare const shadowNodeBrand: unique symbol;
/** Opaque reference to an immutable C++ ShadowNode. */
export type ShadowNode = { readonly [shadowNodeBrand]: true };

export function getFabric(): FabricUIManager {
  const fabric = (globalThis as { nativeFabricUIManager?: FabricUIManager }).nativeFabricUIManager;
  if (!fabric) {
    throw new Error(
      "nativeFabricUIManager is not installed: Solid Native requires the bridgeless (Fabric) runtime.",
    );
  }
  return fabric;
}
