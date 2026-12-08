import { OBSERVE } from "solid-js";
import { getFabric } from "./binding";
import { hostOps, isUIValue, liveRoots, RAW_TEXT, setDevtoolsHook, type HostNode } from "./host";

/**
 * The app's side of the Elements tab in RN DevTools (docs/devtools.md). Dev builds install it
 * as `globalThis.__SOLID_NATIVE_DEVTOOLS__`; @vipierozan99/solid-native-metro-config's inspector handler
 * calls it with `Runtime.evaluate` to answer the tab's DOM, CSS and Overlay requests, and it
 * reports tree changes back through a binding the handler adds (`Runtime.addBinding`), as
 * the DOM domain's events.
 *
 * The tree is the host tree: each surface, its native views by name (`View`, `Text`, ...) and
 * their raw text. A node's id is its tag. Props are attributes; `style` is one attribute too.
 * Like Chrome's DOM agent, it only reports changes to nodes the frontend has been sent.
 */

export const BINDING = "__solidNativeDevtoolsEmit";
const DOCUMENT_ID = 1;

interface CdpNode {
  nodeId: number;
  backendNodeId: number;
  parentId?: number;
  nodeType: number;
  nodeName: string;
  localName: string;
  nodeValue: string;
  childNodeCount?: number;
  children?: CdpNode[];
  attributes?: string[];
  documentURL?: string;
  baseURL?: string;
  xmlVersion?: string;
}

type Event = { method: string; params: Record<string, unknown> };

/** Nodes the frontend has, by id. */
const sent = new Map<number, HostNode>();
/** Ids of the nodes whose children the frontend has. */
const expanded = new Set<number>();
/** The devtools' own views (the highlight), left out of the tree. */
const own = new WeakSet<HostNode>();
let queue: Event[] = [];
let flushScheduled = false;
let highlightNode: HostNode | null = null;
/** The view the highlight outlines. */
let highlightTarget: HostNode | null = null;
/** While DevTools' "select an element" is on: a layer over each surface that takes the touches. */
let inspectLayers: HostNode[] = [];

const NAMES: Record<string, string> = {
  RCTView: "View",
  RCTText: "Text",
  RCTVirtualText: "Text",
  RCTScrollView: "ScrollView",
  RCTScrollContentView: "ScrollContent",
  AndroidHorizontalScrollView: "ScrollView",
  AndroidHorizontalScrollContentView: "ScrollContent",
  AndroidTextInput: "TextInput",
  RCTSinglelineTextInputView: "TextInput",
  RCTMultilineTextInputView: "TextInput",
  __SolidNativeRoot: "Surface",
};

const idOf = (node: HostNode) => node.tag;
/** `View` for RCTView; an Expo module's view by its module (`ExpoLinearGradient`), not its adapter. */
const nameOf = (node: HostNode) => NAMES[node.viewName] ?? node.viewName.replace(/^ViewManagerAdapter_/, "");
const isText = (node: HostNode) => node.viewName === RAW_TEXT;
const shownChildren = (node: HostNode) => node.children.filter((c) => !c.virtual && !own.has(c));

/**
 * What every surface renders inside (`setSurfaceWrapper`): @vipierozan99/solid-native-gestures' root view,
 * then its gesture host. The tree leaves it out, as it does the devtools' own views: a surface
 * shows the app. Detectors the app makes stay in: they're its own host nodes.
 */
const SURFACE_WRAPPER = ["RNGestureHandlerRootView", "RNGestureHandlerDetector"];

/** The surface's wrapper nodes, outermost first (none for a surface without one). */
function wrapperOf(root: HostNode): HostNode[] {
  const chain: HostNode[] = [];
  let node = root;
  for (const name of SURFACE_WRAPPER) {
    const children = shownChildren(node);
    if (children.length !== 1 || children[0]!.viewName !== name) break;
    node = children[0]!;
    chain.push(node);
  }
  return chain;
}

/** The node the tree shows for `node`: its surface, for the surface's wrapper. */
function shown(node: HostNode): HostNode {
  const root = rootOf(node);
  return wrapperOf(root).includes(node) ? root : node;
}

/** The children the tree shows: a surface's are its app's, below the wrapper. */
const visibleChildren = (node: HostNode) => shownChildren(node.parent ? node : (wrapperOf(node).at(-1) ?? node));

function describe(node: HostNode, depth: number): CdpNode {
  const id = idOf(node);
  sent.set(id, node);
  if (isText(node)) {
    return { nodeId: id, backendNodeId: id, nodeType: 3, nodeName: "#text", localName: "", nodeValue: String(node.nativeProps.text ?? "") };
  }
  const children = visibleChildren(node);
  const out: CdpNode = {
    nodeId: id,
    backendNodeId: id,
    nodeType: 1,
    nodeName: nameOf(node),
    localName: nameOf(node),
    nodeValue: "",
    childNodeCount: children.length,
    attributes: attributes(node),
  };
  // Like Chrome, a lone text child comes along, so `<Text>Hello</Text>` reads inline.
  const loneText = children.length === 1 && isText(children[0]!);
  if (depth !== 0 || loneText) {
    out.children = children.map((c) => describe(c, depth - 1));
    expanded.add(id);
  }
  return out;
}

function attributes(node: HostNode): string[] {
  const out: string[] = [];
  if (!node.parent && node.rootTag !== undefined) out.push("rootTag", String(node.rootTag));
  const component = componentOf(node);
  if (component) out.push("component", component);
  for (const key in node.nativeProps) {
    if (key in node.style || key === "text") continue;
    const value = node.nativeProps[key];
    out.push(key, key in node.handlers ? "ƒ" : format(value));
  }
  const style = Object.entries(node.style)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}: ${format(v)}`)
    .join("; ");
  if (style) out.push("style", style);
  return out;
}

/**
 * Components the tree doesn't name: Solid Native's primitives and Solid's control flow. A
 * view's children are created inside the primitive that holds them, so without this every
 * Text would read as made by `View`.
 */
const BUILT_IN = new Set([
  "View", "Text", "ScrollView", "TextInput", "Pressable", "List",
  "For", "Index", "Repeat", "Show", "Switch", "Match", "Loading", "Errored", "Reveal", "Dynamic", "Portal",
  // Components without a name: nativeComponent's and requireNativeView's, among others.
  "Anonymous",
  // A context's provider (the gesture root's, around every surface).
  "provider",
]);

/** The innermost app component the view was created in (`Inbox`), from Solid's owner names. */
function componentOf(node: HostNode): string | undefined {
  return componentPath(node).at(-1);
}

/** The app components the view was created in, outermost first (`["Playground", "Inbox"]`). */
function componentPath(node: HostNode): string[] {
  const path = node.owner ? OBSERVE?.ownerPath(node.owner) : undefined;
  if (!path) return [];
  const out: string[] = [];
  for (const entry of path) {
    if (!entry.startsWith("<")) continue;
    const component = entry.slice(1, -1);
    if (!BUILT_IN.has(component) && out.at(-1) !== component) out.push(component);
  }
  return out;
}

function format(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (isUIValue(value)) return "(UI value)";
  try {
    // A UI value's JS side holds nothing to show; its value lives on the UI thread.
    return JSON.stringify(value, (_key, v) => (isUIValue(v) ? "(UI value)" : v)) ?? String(value);
  } catch {
    return String(value);
  }
}

function emit(event: Event): void {
  queue.push(event);
  if (flushScheduled) return;
  flushScheduled = true;
  // After the task's commit, so a burst of changes goes out as one message.
  setTimeout(flush, 0);
}

function flush(): void {
  flushScheduled = false;
  const events = queue;
  queue = [];
  const binding = (globalThis as Record<string, unknown>)[BINDING] as ((payload: string) => void) | undefined;
  if (binding && events.length) binding(JSON.stringify(events));
}

function previousId(parent: HostNode, node: HostNode): number {
  const siblings = visibleChildren(parent);
  const index = siblings.indexOf(node);
  return index > 0 ? idOf(siblings[index - 1]!) : 0;
}

function forget(node: HostNode): void {
  sent.delete(idOf(node));
  expanded.delete(idOf(node));
  for (const child of node.children) forget(child);
}

const parentId = (parent: HostNode) => idOf(shown(parent));

setDevtoolsHook({
  inserted(parent, node) {
    if (own.has(node) || !sent.has(parentId(parent))) return;
    if (shown(node) !== node) {
      // The surface's wrapper went in, with the app in it.
      const root = rootOf(node);
      if (expanded.has(idOf(root))) emit({ method: "DOM.setChildNodes", params: { parentId: idOf(root), nodes: visibleChildren(root).map((c) => describe(c, 0)) } });
      else emit({ method: "DOM.childNodeCountUpdated", params: { nodeId: idOf(root), childNodeCount: visibleChildren(root).length } });
      return;
    }
    if (expanded.has(parentId(parent))) {
      emit({ method: "DOM.childNodeInserted", params: { parentNodeId: parentId(parent), previousNodeId: previousId(parent, node), node: describe(node, 0) } });
    } else {
      emit({ method: "DOM.childNodeCountUpdated", params: { nodeId: parentId(parent), childNodeCount: visibleChildren(parent).length } });
    }
  },
  removed(parent, node) {
    if (own.has(node) || !sent.has(parentId(parent))) return;
    if (expanded.has(parentId(parent))) emit({ method: "DOM.childNodeRemoved", params: { parentNodeId: parentId(parent), nodeId: idOf(node) } });
    else emit({ method: "DOM.childNodeCountUpdated", params: { nodeId: parentId(parent), childNodeCount: visibleChildren(parent).length } });
    forget(node);
    if (contains(node, highlightTarget)) showHighlight(null);
  },
  propChanged(node) {
    if (!sent.has(idOf(node))) return;
    // The frontend diffs nothing itself: send every attribute's current value. Cheap enough
    // for the nodes it has, which are the ones on screen in the tab.
    const attrs = attributes(node);
    for (let i = 0; i < attrs.length; i += 2) emit({ method: "DOM.attributeModified", params: { nodeId: idOf(node), name: attrs[i], value: attrs[i + 1] } });
  },
  textChanged(node) {
    if (!sent.has(idOf(node))) return;
    emit({ method: "DOM.characterDataModified", params: { nodeId: idOf(node), characterData: String(node.nativeProps.text ?? "") } });
  },
});

/** Page coordinates and size of the node's last committed layout, or null when it has none. */
function layout(node: HostNode): [number, number, number, number] | null {
  if (!node.shadow) {
    // A surface root: the size of its first child's surface is the screen's.
    const first = visibleChildren(node)[0];
    return first ? layout(first) : null;
  }
  let rect: [number, number, number, number] | null = null;
  getFabric().measure(node.shadow, (_x, _y, width, height, pageX, pageY) => {
    rect = [pageX, pageY, width, height];
  });
  return rect;
}

/** The deepest node under page point (x, y), by layout. */
function nodeAt(node: HostNode, x: number, y: number): HostNode | null {
  const children = visibleChildren(node);
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i]!;
    if (isText(child)) continue;
    const hit = nodeAt(child, x, y);
    if (hit) return hit;
  }
  if (!node.parent) return null;
  const rect = layout(node);
  return rect && x >= rect[0] && y >= rect[1] && x < rect[0] + rect[2] && y < rect[1] + rect[3] ? node : null;
}

function rootOf(node: HostNode): HostNode {
  let n = node;
  while (n.parent) n = n.parent;
  return n;
}

/** Sends the frontend the path down to `node`, as setChildNodes for each closed ancestor. */
function reveal(node: HostNode): void {
  const path: HostNode[] = [];
  for (let n: HostNode | null = node.parent; n; n = n.parent) path.unshift(n);
  for (const ancestor of path) {
    const id = idOf(ancestor);
    if (expanded.has(id) || !sent.has(id)) continue;
    expanded.add(id);
    emit({ method: "DOM.setChildNodes", params: { parentId: id, nodes: visibleChildren(ancestor).map((c) => describe(c, 0)) } });
  }
  flush();
}

type Edges = [top: number, right: number, bottom: number, left: number];

/** A view's layout rect and its margin, border and padding widths, resolved from its style as Yoga does (LTR). */
interface Box {
  rect: [number, number, number, number];
  margin: Edges;
  border: Edges;
  padding: Edges;
}

function boxOf(node: HostNode): Box | null {
  const rect = layout(node);
  if (!rect) return null;
  const s = node.style;
  // Percentages are of the containing view's width, for every edge.
  const base = node.parent ? (layout(node.parent)?.[2] ?? 0) : 0;
  const px = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.endsWith("%") ? (parseFloat(v) / 100) * base : 0);
  const first = (...keys: string[]) => {
    for (const k of keys) if (s[k] != null) return px(s[k]);
    return 0;
  };
  // `marginStart` over `marginLeft` over `marginHorizontal` over `margin`, and so on.
  const edges = (p: string, w = ""): Edges => {
    const v = w ? [] : [`${p}Vertical`];
    const h = w ? [] : [`${p}Horizontal`];
    return [
      first(`${p}Top${w}`, ...v, `${p}${w}`),
      first(`${p}End${w}`, `${p}Right${w}`, ...h, `${p}${w}`),
      first(`${p}Bottom${w}`, ...v, `${p}${w}`),
      first(`${p}Start${w}`, `${p}Left${w}`, ...h, `${p}${w}`),
    ];
  };
  return { rect, margin: edges("margin"), border: edges("border", "Width"), padding: edges("padding") };
}

/** Chrome's highlight colors. */
const COLORS = { content: "rgba(111, 168, 220, 0.66)", padding: "rgba(147, 196, 125, 0.55)", border: "rgba(255, 229, 153, 0.66)", margin: "rgba(246, 178, 107, 0.66)" };

/**
 * Outlines `node`'s view on the device, over everything in its surface, as Chrome does: its
 * margin, border, padding and content, each in its color. Null removes it.
 */
function showHighlight(node: HostNode | null): void {
  const box = node ? boxOf(node) : null;
  if (highlightNode) {
    const parent = highlightNode.parent;
    if (parent) hostOps.removeNode(parent, highlightNode);
    highlightNode = null;
    highlightTarget = null;
  }
  if (!node || !box) return;
  const [x, y, w, h] = box.rect;
  const [mt, mr, mb, ml] = box.margin.map((m) => Math.max(0, m)) as Edges;
  // Nested views, each band drawn as the view's border: margin, then border, padding, content.
  const band = (edges: Edges, color: string, style: Record<string, unknown>) => {
    const view = hostOps.createElement("RCTView");
    own.add(view);
    hostOps.setProperty(view, "pointerEvents", "none");
    hostOps.setProperty(view, "style", {
      ...style,
      borderTopWidth: edges[0],
      borderRightWidth: edges[1],
      borderBottomWidth: edges[2],
      borderLeftWidth: edges[3],
      borderColor: color,
    });
    return view;
  };
  const outer = band([mt, mr, mb, ml], COLORS.margin, { position: "absolute", left: x - ml, top: y - mt, width: w + ml + mr, height: h + mt + mb });
  const border = band(box.border, COLORS.border, { flex: 1 });
  const padding = band(box.padding, COLORS.padding, { flex: 1 });
  const content = band([0, 0, 0, 0], COLORS.content, { flex: 1, backgroundColor: COLORS.content });
  hostOps.insertNode(padding, content);
  hostOps.insertNode(border, padding);
  hostOps.insertNode(outer, border);
  hostOps.insertNode(rootOf(node), outer);
  highlightNode = outer;
  highlightTarget = node;
}

const contains = (ancestor: HostNode, node: HostNode | null) => {
  for (let n = node; n; n = n.parent) if (n === ancestor) return true;
  return false;
};

const find = (id: number) => sent.get(id) ?? null;

/** `$0` is now `node`; the ones before it move down to `$1`..`$4`. */
function setInspected(node: HostNode): void {
  const g = globalThis as Record<string, unknown>;
  if (g.$0 === node) return;
  for (let i = 4; i > 0; i--) g[`$${i}`] = g[`$${i - 1}`];
  g.$0 = node;
}

const api = {
  document(depth = 2): CdpNode {
    sent.clear();
    expanded.clear();
    expanded.add(DOCUMENT_ID);
    const children = [...liveRoots()].map((root) => describe(root, depth - 1));
    return {
      nodeId: DOCUMENT_ID,
      backendNodeId: DOCUMENT_ID,
      nodeType: 9,
      nodeName: "#document",
      localName: "",
      nodeValue: "",
      childNodeCount: children.length,
      children,
      documentURL: "solid-native://app",
      baseURL: "solid-native://app",
      // An XML document keeps names' case: <View>, not <view>.
      xmlVersion: "1.0",
    };
  },
  children(id: number, depth = 1): CdpNode[] {
    const node = find(id);
    if (!node) return [];
    expanded.add(id);
    return visibleChildren(node).map((c) => describe(c, depth - 1));
  },
  describe(id: number, depth = 0): CdpNode | null {
    const node = find(id);
    return node ? describe(node, depth) : null;
  },
  /** For `DOM.resolveNode`: the node itself, as a remote object ("Store as global variable"). */
  node(id: number): HostNode | null {
    return find(id);
  },
  layout(id: number): [number, number, number, number] | null {
    const node = find(id);
    return node ? layout(node) : null;
  },
  /** The layout rect, and margin, border and padding widths (top, right, bottom, left). */
  box(id: number): Box | null {
    const node = find(id);
    return node ? boxOf(node) : null;
  },
  /**
   * The view selected in the tab (`DOM.setInspectedNode`) becomes `$0` in the console, and
   * the ones before it `$1` to `$4`, as in Chrome. Hermes has no console command-line API,
   * so these are plain globals.
   */
  inspected(id: number): void {
    const node = find(id);
    if (node) setInspected(node);
  },
  style(id: number): [string, string][] {
    const node = find(id);
    if (!node) return [];
    return Object.entries(node.style)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, format(v)]);
  },
  /** Outlines `id`'s view on the device; null hides it. */
  highlight(id: number | null): void {
    showHighlight(id === null ? null : find(id));
  },
  /**
   * DevTools' "select an element" (`Overlay.setInspectMode`): while on, touching the app
   * highlights the view under the finger, and lifting it selects that view in the tab.
   */
  inspect(on: boolean): void {
    for (const layer of inspectLayers) if (layer.parent) hostOps.removeNode(layer.parent, layer);
    inspectLayers = [];
    if (!on) return;
    for (const root of liveRoots()) {
      const layer = hostOps.createElement("RCTView");
      own.add(layer);
      let current: HostNode | null = null;
      const track = (event: { nativeEvent: { pageX: number; pageY: number } }) => {
        const hit = nodeAt(root, event.nativeEvent.pageX, event.nativeEvent.pageY);
        if (hit !== current) {
          current = hit;
          showHighlight(hit);
        }
      };
      hostOps.setProperty(layer, "collapsable", false);
      hostOps.setProperty(layer, "style", { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 });
      hostOps.setProperty(layer, "onTouchStart", track);
      hostOps.setProperty(layer, "onTouchMove", track);
      hostOps.setProperty(layer, "onTouchEnd", () => {
        showHighlight(null);
        if (!current) return;
        reveal(current);
        emit({ method: "Overlay.inspectNodeRequested", params: { backendNodeId: idOf(current) } });
      });
      hostOps.insertNode(root, layer);
      inspectLayers.push(layer);
    }
  },
  /** The node at page point (x, y) in the first surface, revealed to the frontend; its id or 0. */
  nodeAt(x: number, y: number): number {
    for (const root of liveRoots()) {
      const hit = nodeAt(root, x, y);
      if (hit) {
        reveal(hit);
        return idOf(hit);
      }
    }
    return 0;
  },
  /**
   * The on-device Element Inspector's side (the dev menu's "Toggle Element Inspector";
   * core's `ElementInspector`): hit tests that select nothing, a view's details, and selecting
   * one in DevTools' Elements tab when DevTools is open.
   */
  hit(x: number, y: number): HostNode | null {
    for (const root of liveRoots()) {
      const node = nodeAt(root, x, y);
      if (node) return node;
    }
    return null;
  },
  info(node: HostNode): { name: string; components: string[]; style: [string, string][]; box: Box | null; testID?: string } {
    return {
      name: nameOf(node),
      components: componentPath(node),
      style: Object.entries(node.style)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, format(v)]),
      box: boxOf(node),
      testID: typeof node.nativeProps.testID === "string" ? node.nativeProps.testID : undefined,
    };
  },
  /** Outlines the view on the device, as hovering it in the Elements tab does; null hides it. */
  outline(node: HostNode | null): void {
    showHighlight(node);
  },
  /** Selects the view in the Elements tab, if DevTools is open, and makes it `$0`. */
  select(node: HostNode): void {
    setInspected(node);
    reveal(node);
    emit({ method: "Overlay.inspectNodeRequested", params: { backendNodeId: idOf(node) } });
  },
  /** Leaves `node` and what's in it out of the tree and of hit tests: the devtools' own views. */
  hide(node: HostNode): void {
    own.add(node);
  },
  /** For `DOM.pushNodesByBackendIdsToFrontend`: the ids, each revealed. */
  push(ids: number[]): number[] {
    return ids.map((id) => {
      const node = find(id);
      if (!node) return 0;
      reveal(node);
      return id;
    });
  },
  /**
   * Replaces the view's style from the Styles pane, given as `[key, text]`. A value shown
   * unchanged keeps what the app set (objects, UI values). The app's next write of its style
   * wins.
   */
  setStyle(id: number, entries: [string, string][]): void {
    const node = find(id);
    if (!node) return;
    const style: Record<string, unknown> = {};
    for (const [key, text] of entries) {
      const current = node.style[key];
      style[key] = current !== undefined && format(current) === text ? current : parseValue(text);
    }
    hostOps.setProperty(node, "style", style);
  },
  /** Sets a prop from the tab (`DOM.setAttributeValue`); the app's next write of it wins. */
  setAttribute(id: number, name: string, value: string): void {
    const node = find(id);
    if (!node) return;
    let parsed: unknown = value;
    if (name === "style") parsed = parseStyle(value);
    else {
      try {
        parsed = JSON.parse(value);
      } catch {}
    }
    hostOps.setProperty(node, name, parsed);
  },
};

/** `flex: 1; backgroundColor: red` → `{ flex: 1, backgroundColor: "red" }`. */
function parseStyle(text: string): Record<string, unknown> {
  const style: Record<string, unknown> = {};
  for (const part of text.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim();
    if (key) style[key] = parseValue(part.slice(colon + 1));
  }
  return style;
}

/** A style value typed as text: `16` and `16px` are 16, JSON is parsed, anything else stays a string. */
function parseValue(text: string): unknown {
  const raw = text.trim();
  if (/^-?(\d+\.?\d*|\.\d+)px$/.test(raw)) return parseFloat(raw);
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function installDevtools(): void {
  (globalThis as Record<string, unknown>).__SOLID_NATIVE_DEVTOOLS__ = api;
}

export type DevtoolsApi = typeof api;
