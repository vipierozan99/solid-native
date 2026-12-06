import { createUIMemo, processColorUI } from "@solid-native/animated";
import { isUIValue } from "@solid-native/renderer";
import { getOwner, runWithOwner, type Owner } from "solid-js";
import type { Props } from "./extract";

/**
 * UI values in the props that native takes in another form: `fill` and `stroke` become brushes,
 * the transform props become `matrix`. Extraction (react-native-svg's code) can't read a UI value,
 * so for these a UI memo does the same conversion on the UI thread, frame by frame, and the memo
 * is what goes to native (docs/svg.md, "Animating").
 */

/** Whether `value` is a UI value or holds one (in a transform list, an origin pair, …). */
export function holdsUI(value: unknown): boolean {
  if (isUIValue(value)) return true;
  if (Array.isArray(value)) return value.some(holdsUI);
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    for (const key in value) if (holdsUI((value as Props)[key])) return true;
  }
  return false;
}

/** The leaves of `value`, in order: what a memo built from it depends on. */
function leaves(value: unknown, out: unknown[] = []): unknown[] {
  if (isUIValue(value)) out.push(value);
  else if (Array.isArray(value)) for (const item of value) leaves(item, out);
  else if (value !== null && typeof value === "object") for (const key in value) out.push(key), leaves((value as Props)[key], out);
  else out.push(value);
  return out;
}

/**
 * The memos one node made, kept while what they're made from stays the same: a node's native
 * props are rebuilt whenever any of its props changes, and a new memo each time would restart
 * the UI thread's work for it. Made under the node's owner, so they go when the node does.
 */
export class UIMemos {
  private memos = new Map<string, { deps: unknown[]; memo: unknown }>();
  private owner: Owner | null = getOwner();

  get(key: string, source: unknown, make: () => unknown): unknown {
    const deps = leaves(source);
    const last = this.memos.get(key);
    if (last && last.deps.length === deps.length && last.deps.every((d, i) => Object.is(d, deps[i]))) return last.memo;
    const memo = runWithOwner(this.owner, make);
    this.memos.set(key, { deps, memo });
    return memo;
  }
}

/** The memos of the node whose props are being built (set by svgNode around each build). */
let current: UIMemos | null = null;

export function withUIMemos<T>(memos: UIMemos, fn: () => T): T {
  const previous = current;
  current = memos;
  try {
    return fn();
  } finally {
    current = previous;
  }
}

function memos(): UIMemos {
  if (!current) throw new Error("@solid-native/svg: a UI value in a prop outside an SVG element.");
  return current;
}

/** A color held by a UI value, as native's brush: `{ type: 0, payload: color }` (null for none). */
export function uiBrush(key: string, color: unknown): unknown {
  const source = color as () => unknown;
  return memos().get(key, color, () =>
    createUIMemo(() => {
      const value = source();
      if (value == null || value === "none") return null;
      const payload = processColorUI(value);
      return payload === null ? null : { type: 0, payload };
    }),
  );
}

/** The transform props that hold UI values, as `matrix`. */
export function uiMatrix(spec: Props): unknown {
  return memos().get("matrix", spec, () =>
    createUIMemo(() => {
      return transformMatrix(resolve(spec) as Props);
    }),
  );
}

/** `value` with its UI values read: on the UI thread, inside a memo, so the reads are tracked. */
function resolve(value: unknown): unknown {
  "worklet";
  if (typeof value === "function") return (value as () => unknown)();
  if (Array.isArray(value)) return value.map(resolve);
  if (value !== null && typeof value === "object") {
    const out: Props = {};
    for (const key in value) out[key] = resolve((value as Props)[key]);
    return out;
  }
  return value;
}

type Matrix = [number, number, number, number, number, number];

/** `m` × `[a b c d tx ty]`, as react-native-svg's Matrix2D `append`. */
function multiply(m: Matrix, a2: number, b2: number, c2: number, d2: number, tx2: number, ty2: number): Matrix {
  "worklet";
  const [a, b, c, d, tx, ty] = m;
  return [a * a2 + c * b2, b * a2 + d * b2, a * c2 + c * d2, b * c2 + d * d2, a * tx2 + c * ty2 + tx, b * tx2 + d * ty2 + ty];
}

/** Matrix2D's `appendTransform`: translate, rotate (degrees), scale and skew about an origin. */
function appendTransform(
  m: Matrix,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  rotation: number,
  skewX: number,
  skewY: number,
  originX: number,
  originY: number,
): Matrix {
  "worklet";
  const r = (rotation % 360) * (Math.PI / 180);
  const cos = rotation % 360 ? Math.cos(r) : 1;
  const sin = rotation % 360 ? Math.sin(r) : 0;
  const a2 = cos * scaleX;
  const b2 = sin * scaleX;
  const c2 = -sin * scaleY;
  const d2 = cos * scaleY;
  let out: Matrix;
  if (skewX || skewY) {
    const b1 = Math.tan(skewY * (Math.PI / 180));
    const c1 = Math.tan(skewX * (Math.PI / 180));
    out = multiply(m, a2 + c1 * b2, b1 * a2 + b2, c2 + c1 * d2, b1 * c2 + d2, x, y);
  } else {
    out = multiply(m, a2, b2, c2, d2, x, y);
  }
  if (originX || originY) {
    out[4] -= originX * out[0] + originY * out[2];
    out[5] -= originX * out[1] + originY * out[3];
  }
  return out;
}

/** extractTransform's `universal2axis`: a pair from `[x, y]`, `"x, y"` or one number, the axis props first. */
function pair(universal: unknown, axisX: unknown, axisY: unknown, fallback: number): [number, number] {
  "worklet";
  let x: number | undefined;
  let y: number | undefined;
  if (typeof universal === "number") x = y = universal;
  else if (typeof universal === "string") {
    const parts = universal.split(/\s*,\s*/);
    x = +parts[0]!;
    y = parts.length === 2 ? +parts[1]! : x;
  } else if (Array.isArray(universal)) {
    x = +universal[0];
    y = universal.length === 2 ? +universal[1] : x;
  }
  if (axisX != null && !isNaN(+(axisX as number))) x = +(axisX as number);
  if (axisY != null && !isNaN(+(axisY as number))) y = +(axisY as number);
  return [x || fallback, y || fallback];
}

function angle(value: unknown): number {
  "worklet";
  if (typeof value === "number") return value;
  const s = String(value);
  return s.endsWith("rad") ? parseFloat(s) * (180 / Math.PI) : parseFloat(s);
}

/** One entry of an RN-style transform list (`{ rotate: "45deg" }`), appended to `m`. */
function appendListEntry(m: Matrix, entry: Props): Matrix {
  "worklet";
  for (const key in entry) {
    const v = entry[key];
    switch (key) {
      case "translateX":
        return multiply(m, 1, 0, 0, 1, +(v as number), 0);
      case "translateY":
        return multiply(m, 1, 0, 0, 1, 0, +(v as number));
      case "scale":
        return multiply(m, +(v as number), 0, 0, +(v as number), 0, 0);
      case "scaleX":
        return multiply(m, +(v as number), 0, 0, 1, 0, 0);
      case "scaleY":
        return multiply(m, 1, 0, 0, +(v as number), 0, 0);
      case "rotate": {
        const r = angle(v) * (Math.PI / 180);
        return multiply(m, Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0);
      }
      case "skewX":
        return multiply(m, 1, 0, Math.tan(angle(v) * (Math.PI / 180)), 1, 0, 0);
      case "skewY":
        return multiply(m, 1, Math.tan(angle(v) * (Math.PI / 180)), 0, 1, 0, 0);
      case "matrix": {
        const [a, b, c, d, tx, ty] = v as number[];
        return multiply(m, a!, b!, c!, d!, tx!, ty!);
      }
    }
  }
  return m;
}

/** The transform props (extractTransform's `props2transform`), appended to `m`. */
function appendProps(m: Matrix, props: Props): Matrix {
  "worklet";
  const x = Array.isArray(props.x) ? props.x[0] : props.x;
  const y = Array.isArray(props.y) ? props.y[0] : props.y;
  const [tx, ty] = pair(props.translate, props.translateX || x, props.translateY || y, 0);
  const [ox, oy] = pair(props.origin, props.originX, props.originY, 0);
  const [sx, sy] = pair(props.scale, props.scaleX, props.scaleY, 1);
  const [kx, ky] = pair(props.skew, props.skewX, props.skewY, 0);
  const rotation = props.rotation == null ? 0 : +(props.rotation as number) || 0;
  return appendTransform(m, tx + ox, ty + oy, sx, sy, rotation, kx, ky, ox, oy);
}

/**
 * extractTransform, for transform props whose UI values have been read: the props, then
 * `transform` (an RN-style list, a matrix, or an object of the props). An SVG transform string
 * can't hold UI values, so it isn't handled here.
 */
export function transformMatrix(props: Props): Matrix {
  "worklet";
  let m: Matrix = appendProps([1, 0, 0, 1, 0, 0], props);
  const transform = props.transform;
  if (Array.isArray(transform)) {
    if (typeof transform[0] === "number") {
      const [a, b, c, d, tx, ty] = transform as number[];
      m = multiply(m, a!, b!, c!, d!, tx!, ty!);
    } else {
      for (const entry of transform) m = appendListEntry(m, entry as Props);
    }
  } else if (transform !== null && typeof transform === "object") {
    m = appendProps(m, transform as Props);
  }
  return m;
}

/** The props extractTransform reads. */
export const TRANSFORM_KEYS = [
  "transform",
  "translate",
  "translateX",
  "translateY",
  "origin",
  "originX",
  "originY",
  "scale",
  "scaleX",
  "scaleY",
  "skew",
  "skewX",
  "skewY",
  "rotation",
  "x",
  "y",
] as const;
