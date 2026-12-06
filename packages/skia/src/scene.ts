import { createUIMemo } from "@solid-native/animated";
import { isUIValue, type JSX } from "@solid-native/renderer";
import { children as resolveChildren, getOwner, runWithOwner, type Owner } from "solid-js";

/**
 * The scene a Canvas draws: react-native-skia's scene graph (`sksg/Node`), plain objects that its
 * recorder walks. Our components describe their part of it; the Canvas builds the graph from
 * them whenever a prop changes, and records it (./canvas.tsx).
 */

export type Props = Record<string, unknown>;

/** A node of Skia's scene graph, as its recorder takes it. */
export interface SceneNode {
  type: string;
  props: Props;
  children: SceneNode[];
}

/**
 * What Skia's recorder takes as an animated value: Reanimated's shared value, by its marker.
 * Native reads `value` when it records, and again on the UI thread for each update.
 */
export interface SharedValueLike {
  readonly _isReanimatedSharedValue: true;
  value: unknown;
  name?: string;
}

const ELEMENT = Symbol("SkiaElement");

/** What a Skia component returns: it adds its scene nodes when the Canvas builds the scene. */
export interface SkiaElement {
  readonly [ELEMENT]: (scene: Scene) => SceneNode[];
}

export function isElement(value: unknown): value is SkiaElement {
  return typeof value === "object" && value !== null && ELEMENT in value;
}

/** A component's element: `build` gives its scene nodes, reading its props (tracked by the Canvas). */
export function element(build: (scene: Scene) => SceneNode[]): JSX.Element {
  return { [ELEMENT]: build } as unknown as JSX.Element;
}

/** An element's resolved children, and what it keeps between builds. */
export class ElementState {
  readonly children: () => unknown[];
  private memos = new Map<string, { deps: unknown[]; memo: unknown }>();
  private owner: Owner | null = getOwner();

  constructor(children: () => unknown) {
    const resolved = resolveChildren(children as () => JSX.Element);
    this.children = () => resolved.toArray();
  }

  /**
   * A UI memo reading `value`'s UI values, kept while they stay the same: the scene is rebuilt
   * whenever a prop changes, and a new memo each time would restart the UI thread's work.
   */
  memo(key: string, value: unknown): unknown {
    const deps = leaves(value);
    const last = this.memos.get(key);
    if (last && last.deps.length === deps.length && last.deps.every((d, i) => Object.is(d, deps[i]))) return last.memo;
    let memo: unknown;
    runWithOwner(this.owner, () => {
      memo = createUIMemo(() => {
        "worklet";
        return resolve(value);
      });
    });
    this.memos.set(key, { deps, memo });
    return memo;
  }
}

/** One build of a Canvas's scene: the nodes, and the UI values found in their props. */
export class Scene {
  /** Each UI value, and the shared value it is to Skia's recorder. */
  readonly shared = new Map<unknown, SharedValueLike>();

  /** The scene nodes of `children`: elements build theirs; anything else is skipped. */
  nodes(children: unknown[]): SceneNode[] {
    const out: SceneNode[] = [];
    for (const child of children) {
      if (isElement(child)) out.push(...child[ELEMENT](this));
      else if (child != null && child !== false && child !== true && __DEV__) {
        console.warn(`@solid-native/skia: only Skia elements go in a Canvas, got ${typeof child === "string" ? `"${child}"` : typeof child}.`);
      }
    }
    return out;
  }

  /**
   * An element's props for Skia: `defaults` under them, without `children`, and UI values as
   * shared values. A prop holding UI values inside an array or object (`transform={[{ rotate: a }]}`)
   * becomes one UI memo of the whole value: Skia animates props, not parts of them.
   */
  props(state: ElementState, props: Props, defaults?: Props, omit?: readonly string[]): Props {
    const out: Props = { ...defaults };
    for (const key of Object.keys(props)) {
      if (key === "children" || omit?.includes(key)) continue;
      const value = props[key];
      if (value === undefined) continue;
      out[key] = isHandle(value) ? this.share(value) : isUIValue(value) ? this.share(state.memo(key, value)) : value;
    }
    return out;
  }

  private share(handle: unknown): SharedValueLike {
    let shared = this.shared.get(handle);
    if (!shared) this.shared.set(handle, (shared = { _isReanimatedSharedValue: true, value: undefined }));
    return shared;
  }
}

/** Whether `value` is a UI value itself (the renderer's `isUIValue` is also true for one holding them). */
function isHandle(value: unknown): boolean {
  return typeof value === "function" && isUIValue(value);
}

/** The leaves of `value`, in order: what a memo made from it depends on. */
function leaves(value: unknown, out: unknown[] = []): unknown[] {
  if (isHandle(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) leaves(item, out);
  else if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    for (const key in value) out.push(key), leaves((value as Props)[key], out);
  } else out.push(value);
  return out;
}

/** `value` with its UI values read: on the UI thread, in a memo, so the reads are tracked. */
function resolve(value: unknown): unknown {
  "worklet";
  if (typeof value === "function") return (value as () => unknown)();
  if (Array.isArray(value)) return value.map(resolve);
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Props = {};
    for (const key in value) out[key] = resolve((value as Props)[key]);
    return out;
  }
  return value;
}

declare const __DEV__: boolean | undefined;
