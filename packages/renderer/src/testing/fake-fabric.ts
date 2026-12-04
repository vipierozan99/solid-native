import type { FabricEventHandler, FabricUIManager, RawProps, ShadowNode } from "../binding";

/**
 * In-memory stand-in for `nativeFabricUIManager` that enforces the semantics the renderer
 * relies on: nodes are immutable once committed (sealed), clones merge partial props with
 * `null` resetting a key, and each `completeRoot` replaces the surface's tree. It counts
 * calls so tests can assert how much work a flush does.
 */
export class FakeFabric implements FabricUIManager {
  readonly calls: Record<CallName, number> = emptyCalls();
  private readonly surfaces = new Map<number, FakeNode[]>();
  private eventHandler: FabricEventHandler | null = null;

  install(): this {
    (globalThis as { nativeFabricUIManager?: FabricUIManager }).nativeFabricUIManager = this;
    return this;
  }

  /** Committed children of a surface, or `undefined` if it never committed. */
  root(rootTag: number): FakeNode[] | undefined {
    return this.surfaces.get(rootTag);
  }

  /** Readable snapshot of a surface: raw text collapses to strings. */
  toJSON(rootTag: number): JSONNode[] {
    return (this.surfaces.get(rootTag) ?? []).map(toJSON);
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

  /** Simulates native dispatching an event through the node's EventEmitter. */
  dispatchEvent(target: FakeNode, type: string, payload: Record<string, unknown> = {}): void {
    if (!this.eventHandler) throw new Error("No event handler registered");
    this.eventHandler(target.instanceHandle, type, { ...payload, target: target.tag });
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

export type JSONNode = string | { type: string; props: RawProps; children: JSONNode[] };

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

type CallName = Exclude<keyof FabricUIManager, "registerEventHandler">;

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
