import { DEV, flush, getOwner, OBSERVE, reconcile, runWithOwner, snapshot, type Owner } from "solid-js";
import { BUILT_IN } from "./built-ins";
import { isUIValue, liveRoots, type HostNode } from "./host";

/**
 * Tests read and set the app's signals by name, through Solid's dev graph (docs/testing.md,
 * "App state"). From a `testID`, the view's owner leads to the component that rendered it; that
 * component's signals, memos and stores are listed by the names the babel preset gives them in
 * dev builds (`primitive-names.cjs`). Dev only: `DEV` is undefined in release builds.
 *
 * Solid's nodes keep their value and name in fields that aren't public (`_value`, `_name`): they
 * are read here only, in `nodeValue` and `nodeName`.
 */

/** A node as a test sees it. */
export interface StateEntry {
  /** As the babel preset names it (`createTodos.todos`). */
  name: string | null;
  kind: "signal" | "memo" | "store";
  /** The value as JSON: functions, UI values and cycles as `"[function]"`, `"[UIValue]"`, `"[circular]"`. `"[pending]"` while async. */
  value: unknown;
  loc?: string;
}

/** Which component's state: the `index`th view with the testID (default the first), and the component by name when it isn't the nearest one with state. */
export interface StateTarget {
  index?: number;
  /** A component the view is inside (`"TodoScreen"`), for when a nearer one has state of its own. */
  component?: string;
}

export interface ComponentState {
  /** The component's name (`TodoScreen`); null for state created outside any component. */
  component: string | null;
  /** The components it's inside, outermost first, itself last. */
  path: string[];
  loc?: string;
  entries: StateEntry[];
}

type Node = Record<string, unknown>;

interface NamedStore {
  name: string;
  loc?: string;
  proxy: object;
  /** The store's setter; none for a projection, which derives its value. */
  set?: (fn: unknown) => void;
  owner: Owner | null;
}

interface Found {
  name: string | null;
  kind: StateEntry["kind"];
  loc?: string;
  node?: Node;
  store?: NamedStore;
}

/** Stores the babel preset named, by the owner they were created under. */
const stores = new WeakMap<Owner, Set<NamedStore>>();
const unownedStores = new Set<NamedStore>();
const storeOf = new WeakMap<object, NamedStore>();
/** Signals and memos created with no owner (a module's top level), weakly held. */
const unowned = new Set<WeakRef<Node> | { deref(): Node }>();
const STATUS_PENDING = 1;
const STATUS_ERROR = 2;

/** Solid's names for nodes created without one. */
const DEFAULT_NAMES = new Set(["signal", "computed", "effect"]);
/** The node's name; null for Solid's defaults, which named nodes (with a `loc`) can't be confused with. */
const nodeName = (node: Node): string | null =>
  typeof node._name === "string" && !(DEFAULT_NAMES.has(node._name) && node._loc === undefined) ? node._name : null;
const nodeLoc = (node: Node): string | undefined => (typeof node._loc === "string" ? node._loc : undefined);
const isComponent = (owner: Node): boolean => typeof owner._name === "string" && owner._name.startsWith("<");
/** A memo: a computation that isn't an effect (effects have a `_type`). */
const isMemo = (node: Node): boolean => typeof node._fn === "function" && node._type === undefined;

function nodeValue(node: Node): unknown {
  const status = typeof node._statusFlags === "number" ? node._statusFlags : 0;
  if (status & STATUS_PENDING) return "[pending]";
  if (status & STATUS_ERROR) return "[error]";
  return node._value;
}

const weak = (node: Node) => (typeof WeakRef === "function" ? new WeakRef(node) : { deref: () => node });

/**
 * Called by the code the babel preset adds around each named store: `createStore(…)`'s result,
 * with its name. Keeps the store's setter, which a whole-store write goes through.
 */
function registerStore(result: unknown, name: string, loc?: string): unknown {
  const tuple = Array.isArray(result);
  const proxy = (tuple ? result[0] : result) as object | undefined;
  if (proxy && typeof proxy === "object") {
    const owner = getOwner();
    const store: NamedStore = { name, loc, proxy, set: tuple ? (result[1] as NamedStore["set"]) : undefined, owner };
    storeOf.set(proxy, store);
    if (!owner) unownedStores.add(store);
    else {
      let set = stores.get(owner);
      if (!set) stores.set(owner, (set = new Set()));
      set.add(store);
    }
  }
  return result;
}

let installed = false;

/** Dev builds: before the app's modules load, so their top-level state is seen. */
export function installStateAccess(): void {
  if (installed || !DEV) return;
  installed = true;
  (globalThis as Record<string, unknown>).__SOLID_NATIVE_STORE__ = registerStore;
  const hooks = DEV.hooks;
  const previousGraph = hooks.onGraph;
  hooks.onGraph = (value, owner) => {
    previousGraph?.(value, owner);
    if (!owner && value && typeof value === "object" && !storeOf.has(value)) unowned.add(weak(value as Node));
  };
  const previousOwner = hooks.onOwner;
  hooks.onOwner = (owner) => {
    previousOwner?.(owner);
    const node = owner as unknown as Node;
    if (!node._parent && isMemo(node)) unowned.add(weak(node));
  };
}

/** The `index`th host node with this `testID`, in tree order. */
function viewFor(testID: string, index: number): HostNode {
  const found: HostNode[] = [];
  const walk = (node: HostNode) => {
    if (node.nativeProps.testID === testID && !node.removed) found.push(node);
    for (const child of node.children) walk(child);
  };
  for (const root of liveRoots()) walk(root);
  const view = found[index];
  if (!view) throw new Error(found.length ? `Only ${found.length} views have testID "${testID}" (asked for index ${index}).` : `No view has testID "${testID}".`);
  return view;
}

/**
 * The component whose state a view stands for: the nearest one around it that has named state, or
 * the one named `component`. Not simply the nearest: children passed to a layout component
 * (`<Section>{…}</Section>`) are created under it, not under the component that wrote them.
 */
function componentOwner(view: HostNode, component?: string): Owner {
  const seen: string[] = [];
  let nearest: Owner | null = null;
  for (let owner = view.owner; owner; owner = DEV!.getParent(owner)) {
    const name = (owner as unknown as Node)._name;
    if (typeof name !== "string" || !name.startsWith("<") || BUILT_IN.has(name.slice(1, -1))) continue;
    if (component !== undefined) {
      if (name === `<${component}>`) return owner;
      seen.push(name);
      continue;
    }
    nearest ??= owner;
    if (collect(owner).length > 0) return owner;
  }
  if (component !== undefined) throw new Error(`The view isn't inside <${component}> (it's inside ${seen.join(", ") || "no component"}).`);
  if (nearest) return nearest;
  throw new Error("The view wasn't created inside a component.");
}

/**
 * Signals, memos and stores of `owner` and of the owners below it that aren't components. Only
 * the ones the babel preset named, which have a location: Solid's and Solid Native's own nodes
 * (a context provider's memos) aren't the app's state.
 */
function collect(owner: Owner): Found[] {
  return collectAll(owner).filter((entry) => entry.loc !== undefined);
}

function collectAll(owner: Owner): Found[] {
  const out: Found[] = [];
  const named = stores.get(owner);
  for (const store of named ?? []) out.push({ name: store.name, kind: "store", loc: store.loc, store });
  // A projection is a memo too; its store entry stands for it.
  const projected = new Set([...(named ?? [])].map((s) => `${s.name}@${s.loc}`));
  for (const value of DEV!.getSignals(owner) as Node[]) {
    if (storeOf.has(value)) continue;
    if (typeof value._fn === "undefined" && "_value" in value) out.push({ name: nodeName(value), kind: "signal", loc: nodeLoc(value), node: value });
    else out.push({ name: null, kind: "store", node: value });
  }
  for (const child of DEV!.getChildren(owner) as unknown as Node[]) {
    if (isComponent(child)) continue;
    if (isMemo(child) && nodeName(child) && !projected.has(`${nodeName(child)}@${nodeLoc(child)}`)) out.push({ name: nodeName(child), kind: "memo", loc: nodeLoc(child), node: child });
    out.push(...collectAll(child as unknown as Owner));
  }
  return out;
}

/** State created with no owner: a module's top-level signals, memos and stores. */
function collectUnowned(): Found[] {
  const out: Found[] = [];
  for (const store of unownedStores) out.push({ name: store.name, kind: "store", loc: store.loc, store });
  for (const ref of unowned) {
    const node = ref.deref();
    if (!node) {
      unowned.delete(ref);
      continue;
    }
    if (storeOf.has(node)) continue;
    if (isMemo(node)) {
      if (nodeName(node)) out.push({ name: nodeName(node), kind: "memo", loc: nodeLoc(node), node });
    } else if ("_value" in node) out.push({ name: nodeName(node), kind: "signal", loc: nodeLoc(node), node });
  }
  return out.filter((entry) => entry.loc !== undefined);
}

/** Source order: by file, line and column. */
function byLoc(a: Found, b: Found): number {
  const parse = (loc?: string) => {
    const match = loc?.match(/^(.*):(\d+):(\d+)$/);
    return match ? ([match[1]!, Number(match[2]), Number(match[3])] as const) : (["￿", 0, 0] as const);
  };
  const [fa, la, ca] = parse(a.loc);
  const [fb, lb, cb] = parse(b.loc);
  return fa < fb ? -1 : fa > fb ? 1 : la - lb || ca - cb;
}

function scope(testID: string | null, { index = 0, component }: StateTarget): { owner: Owner | null; found: Found[] } {
  if (!DEV) throw new Error("State access needs a dev build.");
  if (testID === null) return { owner: null, found: collectUnowned().sort(byLoc) };
  const owner = componentOwner(viewFor(testID, index), component);
  return { owner, found: collect(owner).sort(byLoc) };
}

/** A value as plain JSON. */
export function toPlain(value: unknown, seen = new Set<object>()): unknown {
  // A UI value is a function; isUIValue on an object searches inside it.
  if (typeof value === "function") return isUIValue(value) ? "[UIValue]" : "[function]";
  if (typeof value === "symbol" || typeof value === "bigint") return String(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  if (seen.size >= MAX_DEPTH) return "[…]";
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => toPlain(item, seen));
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [String(k), toPlain(v, seen)]));
    if (value instanceof Set) return [...value].map((item) => toPlain(item, seen));
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return `[${proto?.constructor?.name || "object"}]`;
    const out: Record<string, unknown> = {};
    // Data properties only: a getter (a component's props) runs app code.
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
      if (!descriptor.enumerable) continue;
      out[key] = "value" in descriptor ? toPlain(descriptor.value, seen) : "[getter]";
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

const MAX_DEPTH = 12;

function valueOf(found: Found): unknown {
  if (found.store) return snapshot(found.store.proxy);
  if (found.node) return found.kind === "store" ? snapshot(found.node) : nodeValue(found.node);
  return undefined;
}

function describeScope(owner: Owner | null): Pick<ComponentState, "component" | "path" | "loc"> {
  if (!owner) return { component: null, path: [] };
  const path = (OBSERVE?.ownerPath(owner as never) ?? [])
    .filter((entry) => entry.startsWith("<") && !BUILT_IN.has(entry.slice(1, -1)))
    .map((entry) => entry.slice(1, -1));
  return { component: path.at(-1) ?? null, path, loc: nodeLoc(owner as unknown as Node) };
}

function where(owner: Owner | null): string {
  const { component } = describeScope(owner);
  return component ? `<${component}>` : "the app's top-level state";
}

/** The node `name` stands for, and the path into its value after it (`settings.theme`). */
function resolve(owner: Owner | null, found: Found[], name: string): { found: Found; path: string[] } {
  const matches = (entry: Found, wanted: string) => entry.name === wanted || !!entry.name?.endsWith(`.${wanted}`);
  const exact = found.filter((entry) => matches(entry, name));
  if (exact.length === 1) return { found: exact[0]!, path: [] };
  if (exact.length > 1) throw new Error(`"${name}" matches several in ${where(owner)}: ${exact.map((e) => e.name).join(", ")}.`);
  const parts = name.split(".");
  for (let i = parts.length - 1; i > 0; i--) {
    const head = parts.slice(0, i).join(".");
    const candidates = found.filter((entry) => matches(entry, head));
    if (candidates.length === 1) return { found: candidates[0]!, path: parts.slice(i) };
    if (candidates.length > 1) throw new Error(`"${head}" matches several in ${where(owner)}: ${candidates.map((e) => e.name).join(", ")}.`);
  }
  const names = found.map((e) => e.name).filter(Boolean);
  throw new Error(`No signal, memo or store "${name}" in ${where(owner)} (${names.length ? names.join(", ") : "it has none named"}).`);
}

function at(value: unknown, path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** `value` with `path` set to `next`, copying the objects along the way. */
function withPath(value: unknown, path: string[], next: unknown): unknown {
  if (path.length === 0) return next;
  const [key, ...rest] = path as [string, ...string[]];
  const copy: Record<string, unknown> | unknown[] = Array.isArray(value) ? [...value] : { ...(value as Record<string, unknown>) };
  (copy as Record<string, unknown>)[key] = withPath((value as Record<string, unknown> | undefined)?.[key], rest, next);
  return copy;
}

/** Plain JSON in, so a write can't hand the app the test's objects. */
const fresh = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** The state of the component a view with this `testID` stands for (null: top-level state). */
export function getComponentState(testID: string | null, target: StateTarget = {}): ComponentState {
  const { owner, found } = scope(testID, target);
  return {
    ...describeScope(owner),
    entries: found.map((entry) => ({ name: entry.name, kind: entry.kind, value: toPlain(valueOf(entry)), loc: entry.loc })),
  };
}

/** One value: a node by name, or a path into it (`settings.theme`, `todos.0.title`). */
export function getState(testID: string | null, name: string, target: StateTarget = {}): unknown {
  const { owner, found } = scope(testID, target);
  const { found: entry, path } = resolve(owner, found, name);
  return toPlain(at(valueOf(entry), path));
}

/**
 * Writes a signal, or a store or a path in one, as the app's setter would, then flushes: the
 * renderer commits a task later. A memo can't be set: it names what it derives from.
 */
export function setState(testID: string | null, name: string, value: unknown, target: StateTarget = {}): void {
  const { owner, found } = scope(testID, target);
  const { found: entry, path } = resolve(owner, found, name);
  const next = fresh(value);
  runWithOwner(null, () => {
    if (entry.kind === "memo") {
      const sources = (DEV!.getSources(entry.node as never) as unknown as Node[]).map(nodeName).filter(Boolean);
      throw new Error(`"${entry.name}" is a memo: it derives from ${sources.length ? sources.join(", ") : "nothing named"}. Set those instead.`);
    }
    if (entry.store) {
      const setter = entry.store.set;
      if (!setter) throw new Error(`"${entry.name}" is a projection: it derives its value. Set what it reads instead.`);
      if (path.length === 0) setter(reconcile(next, "id"));
      else
        setter((draft: Record<string, unknown>) => {
          const parent = at(draft, path.slice(0, -1));
          if (parent === null || typeof parent !== "object") throw new Error(`"${name}": nothing at ${path.slice(0, -1).join(".")}.`);
          (parent as Record<string, unknown>)[path.at(-1)!] = next;
        });
    } else {
      DEV!.setSignal(entry.node as never, path.length ? withPath(nodeValue(entry.node!), path, next) : next);
    }
  });
  flush();
}

/** The owner tree below a view's component (or the top-level state), with values, as text. */
export function dumpState(testID: string | null = null, target: StateTarget = {}): string {
  const { owner, found } = scope(testID, target);
  const lines: string[] = [];
  const header = describeScope(owner);
  // Context providers aren't the app's components.
  const path = header.path.filter((c) => !c.endsWith("Context"));
  lines.push(owner ? `${path.map((c) => `<${c}>`).join(" › ")}${header.loc ? `   ${header.loc}` : ""}` : "(top level)");
  const width = Math.max(0, ...found.map((e) => (e.name ?? "").length));
  for (const entry of found) {
    lines.push(`  ${(entry.name ?? "").padEnd(width)}  ${entry.kind.padEnd(6)}  ${summarize(toPlain(valueOf(entry)))}`);
  }
  // The components below that hold state, and the ones on the way to them.
  const below = (o: Owner, depth: number): string[] => {
    const out: string[] = [];
    // Newest first in Solid's list: reversed, they're in tree order.
    for (const child of (DEV!.getChildren(o) as unknown as Node[]).reverse()) {
      const name = String(child._name);
      if (isComponent(child) && !BUILT_IN.has(name.slice(1, -1)) && !name.endsWith("Context>")) {
        const entries = collect(child as unknown as Owner).sort(byLoc);
        const inner = below(child as unknown as Owner, depth + 1);
        if (entries.length || inner.length) {
          out.push(`${"  ".repeat(depth)}${name}${entries.length ? `: ${entries.map((e) => `${e.name} = ${summarize(toPlain(valueOf(e)), 40)}`).join(", ")}` : ""}`, ...inner);
        }
      } else out.push(...below(child as unknown as Owner, depth));
    }
    return out;
  };
  if (owner) lines.push(...below(owner, 1));
  return lines.join("\n");
}

function summarize(value: unknown, max = 80): string {
  const text = JSON.stringify(value) ?? "undefined";
  const prefix = Array.isArray(value) ? `[${value.length} items] ` : "";
  return prefix + (text.length > max ? `${text.slice(0, max - 1)}…` : text);
}
