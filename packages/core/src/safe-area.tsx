// Safe areas, from react-native-safe-area-context's native side (docs/styling.md, "Safe areas"):
// its provider view, which reports the insets of the area it covers, and its SafeAreaView, which
// pads by them natively. The JS is ours: signals instead of React contexts and state.
import { createContext, createSignal, getOwner, onCleanup, useContext, type Accessor } from "solid-js";
import { createElement, type JSX, type NativeSyntheticEvent } from "@solid-native/renderer";
import { forward } from "./forward";
import { applyProps, type Style, type ViewProps } from "./index";

export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The insets of an area, and the area's frame in the window. */
export interface Metrics {
  insets: EdgeInsets;
  frame: Rect;
}

export type Edge = "top" | "right" | "bottom" | "left";
/** `additive`: the inset plus the view's own padding (or margin); `maximum`: the larger of the two. */
export type EdgeMode = "off" | "additive" | "maximum";

interface SafeArea {
  insets: Accessor<EdgeInsets>;
  frame: Accessor<Rect>;
}

const SafeAreaContext = createContext<SafeArea | null>(null);

/**
 * The outermost provider's area: what a read with no owner gets (in a handler, a timer, after an
 * `await`), where there is no nearest provider to find.
 */
let rootArea: SafeArea | null = null;

declare const require: (id: string) => { default?: unknown } & Record<string, unknown>;
let initial: Metrics | null | undefined;

/**
 * The window's metrics when the app started, from the native module's constants: what a provider
 * at the root starts with, so the first frame is already inset. `null` without the module.
 * RN's library exports this as a constant, `initialWindowMetrics`.
 */
export function initialWindowMetrics(): Metrics | null {
  if (initial === undefined) {
    initial = null;
    try {
      // A plain `require(...)`, so Metro bundles it; in Node there's none, and it throws.
      const registry = require("react-native/Libraries/TurboModule/TurboModuleRegistry") as unknown as {
        get(name: string): { getConstants?(): { initialWindowMetrics?: Metrics } } | null;
      };
      initial = registry.get("RNCSafeAreaContext")?.getConstants?.().initialWindowMetrics ?? null;
    } catch {
      // Not linked, or not on a device (Node tests).
    }
  }
  return initial;
}

const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const FILL = { flex: 1 } as const;

const sameInsets = (a: EdgeInsets, b: EdgeInsets) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export interface SafeAreaProviderProps extends ViewProps {
  /** What to start with until native reports. Default: the parent provider's, else `initialWindowMetrics()`. */
  initialMetrics?: Metrics | null;
}

/**
 * The library's `SafeAreaProvider`: a view (flex 1 by default) whose insets, the parts of it the
 * system bars and display cutouts cover, `safeAreaInsets()` reads below it. Put one at the root
 * of the app, and one in each `Modal` that reads insets. Its children render at once, with the
 * starting metrics (RN's renders nothing until native reports, unless given `initialMetrics`).
 */
export function SafeAreaProvider(props: SafeAreaProviderProps): JSX.Element {
  const parent = useContext(SafeAreaContext);
  const start = props.initialMetrics ?? (parent ? { insets: parent.insets(), frame: parent.frame() } : initialWindowMetrics());
  const [insets, setInsets] = createSignal<EdgeInsets>(start?.insets ?? ZERO, { equals: sameInsets });
  const [frame, setFrame] = createSignal<Rect>(start?.frame ?? { x: 0, y: 0, width: 0, height: 0 }, { equals: sameRect });
  const area: SafeArea = { insets, frame };
  if (!parent && !rootArea) {
    rootArea = area;
    onCleanup(() => {
      if (rootArea === area) rootArea = null;
    });
  }

  const node = createElement("RNCSafeAreaProvider");
  applyProps(
    node,
    forward(props, PROVIDER_OWN, {
      get style(): Style {
        return [FILL, props.style];
      },
      onInsetsChange: (event: NativeSyntheticEvent) => {
        const metrics = event.nativeEvent as unknown as Metrics;
        setInsets(metrics.insets);
        if (metrics.frame) setFrame(metrics.frame);
      },
      get children() {
        return <SafeAreaContext value={area}>{props.children}</SafeAreaContext>;
      },
    }) as ViewProps,
  );
  return node;
}

const PROVIDER_OWN = new Set(["initialMetrics", "style", "children"]);

let warned = false;

function nearest(): SafeArea | null {
  // No owner, no context to look up (Solid throws): the root provider's, if one is mounted.
  const area = getOwner() ? useContext(SafeAreaContext) : rootArea;
  if (!area && !warned && typeof __DEV__ !== "undefined" && __DEV__) {
    warned = true;
    console.warn("@solid-native/core: safe-area insets read outside a SafeAreaProvider; they're the window's at launch and won't update. Put a SafeAreaProvider at the root.");
  }
  return area;
}

declare const __DEV__: boolean | undefined;

/**
 * The nearest `SafeAreaProvider`'s insets, as a signal: `paddingTop: safeAreaInsets().top` in a
 * style updates that view when they change (rotation, the keyboard on some devices). Call it
 * when the component is created, below a provider. With no owner (in a handler, a timer, after
 * an `await`) it gives the root provider's. Outside any provider it gives the window's insets at
 * launch, with a warning in dev.
 */
export function safeAreaInsets(): Accessor<EdgeInsets> {
  const area = nearest();
  if (area) return area.insets;
  const insets = initialWindowMetrics()?.insets ?? ZERO;
  return () => insets;
}

/** The nearest `SafeAreaProvider`'s frame in the window, as a signal. See `safeAreaInsets`. */
export function safeAreaFrame(): Accessor<Rect> {
  const area = nearest();
  if (area) return area.frame;
  const frame = initialWindowMetrics()?.frame ?? { x: 0, y: 0, width: 0, height: 0 };
  return () => frame;
}

/** The library's hook, for ports: the insets now. In Solid, prefer `safeAreaInsets()`, which tracks. */
export function useSafeAreaInsets(): EdgeInsets {
  return safeAreaInsets()();
}

/** The library's hook, for ports: the frame now. */
export function useSafeAreaFrame(): Rect {
  return safeAreaFrame()();
}

export interface SafeAreaViewProps extends ViewProps {
  /** Which edges to inset: a list (each `additive`), or a mode per edge. Default: all four. */
  edges?: readonly Edge[] | Readonly<Partial<Record<Edge, EdgeMode>>>;
  /** Inset by padding (default) or by margin. */
  mode?: "padding" | "margin";
}

const ALL_EDGES: Record<Edge, EdgeMode> = { top: "additive", right: "additive", bottom: "additive", left: "additive" };

function nativeEdges(edges: SafeAreaViewProps["edges"]): Record<Edge, EdgeMode> {
  if (edges == null) return ALL_EDGES;
  const record: Partial<Record<Edge, EdgeMode>> = Array.isArray(edges) ? Object.fromEntries(edges.map((edge) => [edge, "additive"])) : (edges as Partial<Record<Edge, EdgeMode>>);
  // Fabric's props want all four.
  return { top: record.top ?? "off", right: record.right ?? "off", bottom: record.bottom ?? "off", left: record.left ?? "off" };
}

/**
 * The library's `SafeAreaView` (`RNCSafeAreaView`): pads (or margins) its content by the
 * insets of the system bars and cutouts it overlaps, measured natively in the same layout pass,
 * so it doesn't jump. Needs no provider. Replaces RN's `SafeAreaView`, which RN deprecated:
 * without `edges` it does the same, on every edge.
 */
export function SafeAreaView(props: SafeAreaViewProps): JSX.Element {
  const node = createElement("RNCSafeAreaView");
  applyProps(
    node,
    forward(props, VIEW_OWN, {
      get edges() {
        return nativeEdges(props.edges);
      },
    }) as ViewProps,
  );
  return node;
}

const VIEW_OWN = new Set(["edges"]);
