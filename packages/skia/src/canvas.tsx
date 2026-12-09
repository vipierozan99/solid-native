import { ReanimatedRecorder } from "@shopify/react-native-skia/lib/module/sksg/Recorder/ReanimatedRecorder";
import { visit } from "@shopify/react-native-skia/lib/module/sksg/Recorder/Visitor";
import { SkiaViewNativeId } from "@shopify/react-native-skia/lib/module/views/SkiaViewNativeId";
import type { Skia as SkiaApiType, SkImage, SkRect } from "@shopify/react-native-skia/lib/module/skia/types";
import { createUIEffect, createUIValue, runOnUISync, type UIValue } from "@vipierozan99/solid-native-animated";
import type { ViewProps } from "@vipierozan99/solid-native-core";
import { createElement, effect, setProp, type HostNode, type JSX } from "@vipierozan99/solid-native-renderer";
import { children as resolveChildren, untrack } from "solid-js";
import { Scene, type SceneNode } from "./scene";

/** Skia's JSI view registry (react-native-skia's `ISkiaViewApi`), as this package uses it. */
interface SkiaViewApi {
  setJsiProperty(nativeId: number, name: string, value: unknown): void;
  applyUpdates(nativeId: number, recorderId: number, values: { value: unknown }[]): void;
  requestRedraw(nativeId: number): void;
  makeImageSnapshot(nativeId: number, rect?: SkRect): SkImage;
}

const skia = () => (globalThis as unknown as { SkiaApi: SkiaApiType }).SkiaApi;
const views = () => (globalThis as unknown as { SkiaViewApi: SkiaViewApi }).SkiaViewApi;

/** What a Canvas's `ref` gets. */
export interface CanvasRef {
  /** The canvas's drawing as an image (of `rect`, or all of it). */
  makeImageSnapshot(rect?: SkRect): SkImage;
  /** Draws it again (a drawing doesn't change on its own, so this is rarely needed). */
  redraw(): void;
  /** The canvas's native view. */
  readonly node: HostNode;
}

export interface CanvasProps extends Omit<ViewProps, "ref" | "children"> {
  children?: JSX.Element;
  ref?: CanvasRef | ((canvas: CanvasRef) => void);
  /** Outlines what's drawn, and shows frame times. */
  debug?: boolean;
  /** The canvas has no transparent pixels, which draws faster. */
  opaque?: boolean;
  /** Android's view for the drawing: a TextureView by default, a SurfaceView with `"SurfaceView"`. */
  androidSurfaceType?: "auto" | "SurfaceView" | "TextureView";
  /** Draws a first frame before the view shows, to avoid a blank one. */
  androidWarmup?: boolean;
}

/** Which animated values the drawing reads, for its UI effect: none when it has none. */
interface Live {
  recorderId: number;
  values: unknown[];
}

/**
 * A surface to draw on with Skia: react-native-skia's native view (`SkiaPictureView`), drawn
 * from the Skia elements inside (`<Circle>`, `<Path>`, `<Group>`, …), which describe a scene
 * as its React components do (docs/skia.md).
 *
 * Whenever a prop of an element changes, the scene is built again and recorded with Skia's own
 * recorder on JS; the native view then replays the recording on each draw. UI values in props
 * don't cause a new recording: the recording holds them as variables, and a UI effect hands
 * their new values to the view on the UI thread, frame by frame, as Skia's Reanimated support
 * does. So an animation driven by UI values runs without JS.
 */
export function Canvas(props: CanvasProps): JSX.Element {
  const nativeId = SkiaViewNativeId.current++;
  const node = createElement("SkiaPictureView");
  const children = resolveChildren(() => props.children);

  effect(
    () => viewProps(props, nativeId),
    (next: Record<string, unknown>, prev?: Record<string, unknown>) => {
      for (const key in next) if (next[key] !== prev?.[key]) setProp(node, key, next[key], prev?.[key]);
      if (prev) for (const key in prev) if (!(key in next)) setProp(node, key, undefined, prev[key]);
    },
  );

  // The UI effect reads the current recording's animated values, and hands them to the view
  // when any changes. One per canvas: a new recording only changes what it reads.
  const live: UIValue<Live | null> = createUIValue<Live | null>(null);
  const viewApi = views();
  createUIEffect(() => {
    "worklet";
    const current = live();
    if (!current) return;
    const values = current.values.map((read) => ({ value: (read as () => unknown)() }));
    viewApi.applyUpdates(nativeId, current.recorderId, values);
  });

  effect(
    () => {
      const scene = new Scene();
      return { scene, nodes: scene.nodes(children.toArray()) };
    },
    ({ scene, nodes }: { scene: Scene; nodes: SceneNode[] }) => record(nativeId, scene, nodes, live),
  );

  // Read once, as a ref is: untracked, or a spread's props (a merge) warn about the read.
  const setRef = untrack(() => props.ref);
  if (typeof setRef === "function") {
    const canvas: CanvasRef = {
      makeImageSnapshot: (rect) => views().makeImageSnapshot(nativeId, rect),
      redraw: () => views().requestRedraw(nativeId),
      node: node as HostNode,
    };
    setRef(canvas);
  }
  return node as unknown as JSX.Element;
}

/** The native view's props: the canvas's own, and the id Skia finds it by. */
function viewProps(props: CanvasProps, nativeId: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(props)) {
    if (key === "children" || key === "ref") continue;
    out[key] = (props as Record<string, unknown>)[key];
  }
  out.nativeID = String(nativeId);
  // Skia draws into this view: it mustn't be flattened away.
  out.collapsable = false;
  return out;
}

/**
 * Records the scene with Skia's recorder and hands the recording to the view, which owns it
 * from then on (react-native-skia's NativeReanimatedContainer). Its animated values are
 * recorded at their current values, read from the UI thread.
 */
function record(nativeId: number, scene: Scene, nodes: SceneNode[], live: UIValue<Live | null>): void {
  const handles = [...scene.shared.keys()];
  if (handles.length > 0) {
    const values = runOnUISync((read: unknown[]) => {
      "worklet";
      return read.map((value) => (value as () => unknown)());
    }, handles);
    handles.forEach((handle, i) => (scene.shared.get(handle)!.value = values[i]));
  }
  const recorder = new ReanimatedRecorder(skia());
  visit(recorder, nodes as never);
  // In the order it named them (variable0, variable1, …), which is how native matches updates.
  const shared = recorder.getSharedValues() as unknown[];
  const byShared = new Map<unknown, unknown>([...scene.shared].map(([handle, value]) => [value, handle]));
  const native = recorder.getRecorder();
  const recorderId = native.getId();
  views().setJsiProperty(nativeId, "recorder", native);
  // The view owns the recording now: our wrapper would only keep it alive.
  native.dispose();
  live.set(shared.length > 0 ? { recorderId, values: shared.map((value) => byShared.get(value)) } : null);
}
