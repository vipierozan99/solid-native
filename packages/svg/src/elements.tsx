import { children as resolveChildren, For, Show } from "solid-js";
import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";
import { devWarn, flattenStyle, processColor, type JSX } from "@vipierozan99/solid-native-renderer";
import {
  extractCommon,
  extractFont,
  extractLengthList,
  extractOpacity,
  extractPolyPoints,
  extractTransform,
  extractViewBox,
  offsetOf,
  propsAndStyles,
  units,
  type Props,
} from "./extract";
import { idOf } from "./extract";
import { svgNode } from "./node";
import type * as T from "./types";

/**
 * react-native-svg's elements as Solid components (docs/svg.md). Each one ports its element's
 * `render()` from react-native-svg 15.16: the same native component, the same native props, and
 * its `defaultProps` (native reads a missing length as null and crashes).
 */

const p = (props: object) => props as Props;

/** The props every element shares, with `x` and `y` left out when the element reads them itself. */
const common = (props: object, withoutXY = false) =>
  extractCommon(withoutXY ? { ...propsAndStyles(p(props)), x: null, y: null } : propsAndStyles(p(props)));

const INHERITED_G_PROPS = [
  "font",
  "fill",
  "fillOpacity",
  "fillRule",
  "stroke",
  "strokeWidth",
  "strokeOpacity",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeLinecap",
  "strokeLinejoin",
  "strokeMiterlimit",
] as const;

/**
 * The drawing's root: a native view, sized by `width` and `height` (both `"100%"` when neither is
 * given and it isn't absolutely positioned), with the drawing's coordinates in `viewBox`.
 * Fill, stroke and font props given here are inherited by every shape in it.
 */
export function Svg(props: T.SvgProps): JSX.Element {
  return svgNode(
    "RNSVGSvgViewAndroid",
    props,
    () => {
      const style = (flattenStyle(props.style) ?? {}) as Props;
      let width = props.width ?? style.width;
      let height = props.height ?? style.height;
      if (width === undefined && height === undefined && style.position !== "absolute") width = height = "100%";
      const rootStyle: Props = { backgroundColor: "transparent", borderWidth: 0, ...style };
      if (props.opacity != null) rootStyle.opacity = extractOpacity(props.opacity);
      if (width != null && height != null) {
        rootStyle.width = sizeOf(width);
        rootStyle.height = sizeOf(height);
        rootStyle.flex = 0;
      }
      return {
        style: rootStyle,
        bbWidth: width,
        bbHeight: height,
        color: props.color,
        testID: props.testID,
        pointerEvents: props.pointerEvents,
        accessible: props.accessible,
        accessibilityLabel: props.accessibilityLabel,
        focusable: Boolean(props.focusable),
        ...(extractViewBox({ viewBox: props.viewBox, preserveAspectRatio: props.preserveAspectRatio }) ?? {}),
      };
    },
    () => <G {...inheritedProps(props)}>{props.children}</G>,
  );
}

/** Getters for the inheritable props Svg passes to its group, so they stay reactive. */
function inheritedProps(props: T.SvgProps): Props {
  const out: Props = {};
  for (const key of INHERITED_G_PROPS) {
    Object.defineProperty(out, key, { get: () => (props as Props)[key], enumerable: true });
  }
  return out;
}

/** `"100"` → 100; `"50%"`, and anything else, as it is. */
function sizeOf(size: unknown): unknown {
  if (typeof size !== "string") return size;
  const n = parseInt(size, 10);
  return isNaN(n) || size.endsWith("%") ? size : n;
}

/** A group: its fill, stroke, font and transform apply to everything in it. */
export function G(props: T.GProps): JSX.Element {
  return svgNode(
    "RNSVGGroup",
    props,
    () => {
      const all = propsAndStyles(p(props));
      const out = extractCommon(all);
      const font = extractFont(all);
      if (Object.keys(font).length > 0) out.font = font;
      return out;
    },
    () => props.children,
  );
}

export function Path(props: T.PathProps): JSX.Element {
  return svgNode("RNSVGPath", props, () => ({ ...common(props), d: props.d }));
}

export function Rect(props: T.RectProps): JSX.Element {
  return svgNode("RNSVGRect", props, () => ({
    ...common(props, true),
    x: props.x ?? 0,
    y: props.y ?? 0,
    width: props.width ?? 0,
    height: props.height ?? 0,
    rx: props.rx,
    ry: props.ry,
  }));
}

export function Circle(props: T.CircleProps): JSX.Element {
  return svgNode("RNSVGCircle", props, () => ({ ...common(props), cx: props.cx ?? 0, cy: props.cy ?? 0, r: props.r ?? 0 }));
}

export function Ellipse(props: T.EllipseProps): JSX.Element {
  return svgNode("RNSVGEllipse", props, () => ({ ...common(props), cx: props.cx ?? 0, cy: props.cy ?? 0, rx: props.rx ?? 0, ry: props.ry ?? 0 }));
}

export function Line(props: T.LineProps): JSX.Element {
  return svgNode("RNSVGLine", props, () => ({ ...common(props), x1: props.x1 ?? 0, y1: props.y1 ?? 0, x2: props.x2 ?? 0, y2: props.y2 ?? 0 }));
}

/** A closed shape through `points` (`"0,0 10,0 10,10"` or a list of numbers): a Path. */
export function Polygon(props: T.PolyProps): JSX.Element {
  return svgNode("RNSVGPath", props, () => ({ ...common(props), d: polyPath(props.points ?? "", true) }));
}

/** An open line through `points`: a Path. */
export function Polyline(props: T.PolyProps): JSX.Element {
  return svgNode("RNSVGPath", props, () => ({ ...common(props), d: polyPath(props.points ?? "", false) }));
}

function polyPath(points: NonNullable<T.PolyProps["points"]>, closed: boolean): string {
  const d = `M${extractPolyPoints(points)}`;
  return closed ? `${d}z` : d;
}

/** Elements defined for reference by id (gradients, clip paths, masks, …), drawn only where used. */
export function Defs(props: { children?: JSX.Element }): JSX.Element {
  return svgNode("RNSVGDefs", {}, () => ({}), () => props.children);
}

/** A clip path, used by an element's `clipPath="url(#id)"`. */
export function ClipPath(props: T.ClipPathProps): JSX.Element {
  return svgNode("RNSVGClipPath", props, () => common(props), () => props.children);
}

const MASK_TYPES: Record<string, number> = { luminance: 0, alpha: 1 };

/** A mask, used by an element's `mask="url(#id)"`. */
export function Mask(props: T.MaskProps): JSX.Element {
  return svgNode(
    "RNSVGMask",
    props,
    () => ({
      ...common(props, true),
      x: props.x ?? "0%",
      y: props.y ?? "0%",
      width: props.width ?? "100%",
      height: props.height ?? "100%",
      maskUnits: props.maskUnits !== undefined ? units[props.maskUnits] : 0,
      maskContentUnits: props.maskContentUnits !== undefined ? units[props.maskContentUnits] : 1,
      maskType: MASK_TYPES[props.maskType ?? "luminance"],
    }),
    () => props.children,
  );
}

/** Draws the element with id `href` (`"#id"`) again, at `x`, `y`. */
export function Use(props: T.UseProps): JSX.Element {
  return svgNode("RNSVGUse", props, () => {
    const href = props.href ?? props.xlinkHref;
    const matched = href?.match(/#([^)]+)'?\)?$/);
    if (!matched) devWarn("SN_INVALID_SVG_PROP", `Invalid \`href\` prop for \`Use\` element, expected a href like "#id", but got: "${href}"`, { key: `href=${href}` });
    return {
      ...common(props, true),
      href: matched?.[1],
      x: props.x ?? 0,
      y: props.y ?? 0,
      width: props.width ?? 0,
      height: props.height ?? 0,
    };
  });
}

// --- Gradients ---------------------------------------------------------------------------------

const STOP = Symbol("Stop");

interface StopDescriptor {
  [STOP]: T.StopProps;
}

/**
 * A gradient's color at `offset` (0 to 1, or `"50%"`). It draws nothing: its gradient reads it.
 */
export function Stop(props: T.StopProps): JSX.Element {
  return { [STOP]: props } as unknown as JSX.Element;
}

/** The `gradient` native prop: each stop's offset and ARGB color, sorted by offset. */
function gradientStops(stops: unknown[]): number[] {
  const out: [number, number][] = [];
  for (const child of stops) {
    if (typeof child !== "object" || child === null || !(STOP in child)) continue;
    const stop = propsAndStyles(p((child as StopDescriptor)[STOP]));
    const offset = offsetOf(stop.offset ?? 0);
    const color = processColor(stop.stopColor ?? "#000");
    if (typeof color !== "number" || isNaN(offset)) {
      devWarn("SN_INVALID_SVG_PROP", `"${String(stop.stopColor)}" is not a valid color or "${String(stop.offset)}" is not a valid offset`, { key: `stop=${String(stop.stopColor)},${String(stop.offset)}` });
      continue;
    }
    const alpha = Math.round(extractOpacity(stop.stopOpacity as number | undefined) * 255);
    out.push([offset, ((color & 0x00ffffff) | (alpha << 24)) | 0]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.flat();
}

function gradient(props: T.GradientProps, stops: () => unknown[]): Props {
  if (!props.id) return {};
  return {
    name: props.id,
    gradient: gradientStops(stops()),
    gradientUnits: (props.gradientUnits && units[props.gradientUnits]) || 0,
    gradientTransform: extractTransform(props.gradientTransform ?? props.transform ?? props),
  };
}

/** A linear gradient from (`x1`, `y1`) to (`x2`, `y2`), used by `fill="url(#id)"` or `stroke`. */
export function LinearGradient(props: T.LinearGradientProps): JSX.Element {
  const stops = resolveChildren(() => props.children);
  return svgNode("RNSVGLinearGradient", props, () => ({
    x1: props.x1 ?? "0%",
    y1: props.y1 ?? "0%",
    x2: props.x2 ?? "100%",
    y2: props.y2 ?? "0%",
    ...gradient(props, () => stops.toArray()),
  }));
}

/** A radial gradient around (`cx`, `cy`), focus (`fx`, `fy`), used by `fill="url(#id)"` or `stroke`. */
export function RadialGradient(props: T.RadialGradientProps): JSX.Element {
  const stops = resolveChildren(() => props.children);
  return svgNode("RNSVGRadialGradient", props, () => {
    const cx = props.cx ?? "50%";
    const cy = props.cy ?? "50%";
    const r = props.r ?? "50%";
    return {
      fx: props.fx ?? cx,
      fy: props.fy ?? cy,
      rx: props.rx ?? r,
      ry: props.ry ?? r,
      cx,
      cy,
      ...gradient(props, () => stops.toArray()),
    };
  });
}

// --- Text --------------------------------------------------------------------------------------

function textProps(props: T.TextProps): Props {
  const all = propsAndStyles(p(props));
  return {
    ...extractCommon({ ...all, x: null, y: null }),
    inlineSize: all.inlineSize,
    baselineShift: all.baselineShift,
    verticalAlign: all.verticalAlign,
    alignmentBaseline: all.alignmentBaseline,
    font: extractFont(all),
    x: extractLengthList(all.x as never),
    y: extractLengthList(all.y as never),
    dx: extractLengthList(all.dx as never),
    dy: extractLengthList(all.dy as never),
    rotate: extractLengthList(all.rotate as never),
  };
}

const isText = (child: unknown) => typeof child === "string" || typeof child === "number";

/**
 * Text in the drawing: strings in it become spans, and `TSpan`s can restyle or move part of it.
 */
export function Text(props: T.TextProps): JSX.Element {
  const kids = resolveChildren(() => props.children);
  return svgNode("RNSVGText", props, () => textProps(props), () => (
    <For each={kids.toArray()}>{(child) => (isText(child) ? <TSpan>{String(child)}</TSpan> : (child as JSX.Element))}</For>
  ));
}

/** Part of a `Text`, with its own position and style. */
export function TSpan(props: T.TextProps): JSX.Element {
  const kids = resolveChildren(() => props.children);
  // Only text in it: native draws it as the span's `content`.
  const content = () => {
    const all = kids.toArray();
    return all.every(isText) ? all.join("") : null;
  };
  return svgNode(
    "RNSVGTSpan",
    props,
    () => ({ ...textProps(props), content: content() }),
    () => (
      <Show when={content() === null}>
        <For each={kids.toArray()}>{(child) => (isText(child) ? <TSpan>{String(child)}</TSpan> : (child as JSX.Element))}</For>
      </Show>
    ),
  );
}

// The component is exported as `Symbol`; named so here, it would shadow the global `Symbol`.
export { SvgSymbol as Symbol };

// --- Reusable content ---------------------------------------------------------------------------

/** A drawing drawn only where a `Use` refers to it, scaled from its `viewBox` to the Use's size. */
function SvgSymbol(props: T.SymbolProps): JSX.Element {
  return svgNode(
    "RNSVGSymbol",
    props,
    () => ({
      name: props.id,
      ...(extractViewBox({ viewBox: props.viewBox, preserveAspectRatio: props.preserveAspectRatio }) ?? {}),
    }),
    () => props.children,
  );
}

/** A tile that fills or strokes a shape, repeated: `fill="url(#id)"`. */
export function Pattern(props: T.PatternProps): JSX.Element {
  return svgNode(
    "RNSVGPattern",
    props,
    () => {
      const matrix = extractTransform(props.patternTransform ?? props.transform ?? props);
      return {
        x: props.x ?? "0%",
        y: props.y ?? "0%",
        width: props.width ?? "100%",
        height: props.height ?? "100%",
        name: props.id,
        matrix,
        patternTransform: matrix,
        patternUnits: (props.patternUnits && units[props.patternUnits]) || 0,
        patternContentUnits: props.patternContentUnits ? units[props.patternContentUnits] : 1,
        ...(extractViewBox({ viewBox: props.viewBox, preserveAspectRatio: props.preserveAspectRatio }) ?? {}),
      };
    },
    () => props.children,
  );
}

/** A drawing at a path's vertices (`markerStart`, `markerMid`, `markerEnd`, or `marker` for all). */
export function Marker(props: T.MarkerProps): JSX.Element {
  return svgNode(
    "RNSVGMarker",
    props,
    () => ({
      name: props.id,
      refX: props.refX ?? 0,
      refY: props.refY ?? 0,
      markerUnits: props.markerUnits ?? "strokeWidth",
      orient: String(props.orient ?? "0"),
      markerWidth: props.markerWidth ?? 3,
      markerHeight: props.markerHeight ?? 3,
      ...(extractViewBox({ viewBox: props.viewBox, preserveAspectRatio: props.preserveAspectRatio }) ?? {}),
    }),
    () => props.children,
  );
}

const ALIGNS = new Set(["xMinYMin", "xMidYMin", "xMaxYMin", "xMinYMid", "xMidYMid", "xMaxYMid", "xMinYMax", "xMidYMax", "xMaxYMax", "none"]);
const MEET_OR_SLICE: Record<string, number> = { meet: 0, slice: 1, none: 2 };

/** A bitmap in the drawing: `href` is `require("./a.png")`, `{ uri }` or a URL. */
export function Image(props: T.ImageProps): JSX.Element {
  return svgNode("RNSVGImage", props, () => {
    const [align, meetOrSlice] = (props.preserveAspectRatio ?? "").trim().split(/\s+/);
    const href = props.href ?? props.xlinkHref;
    return {
      ...common(props, true),
      x: props.x ?? 0,
      y: props.y ?? 0,
      width: props.width ?? 0,
      height: props.height ?? 0,
      onLoad: props.onLoad,
      meetOrSlice: (meetOrSlice && MEET_OR_SLICE[meetOrSlice]) || 0,
      align: align && ALIGNS.has(align) ? align : "xMidYMid",
      src: href == null ? null : resolveAssetSource(typeof href === "string" ? { uri: href } : href),
    };
  });
}

/** Text along a path: `href="#path"`, inside a `Text`. */
export function TextPath(props: T.TextPathProps): JSX.Element {
  const kids = resolveChildren(() => props.children);
  return svgNode(
    "RNSVGTextPath",
    props,
    () => ({
      ...common(props, true),
      font: {},
      href: idOf("href", props.href ?? props.xlinkHref),
      startOffset: props.startOffset ?? 0,
      method: props.method,
      spacing: props.spacing,
      side: props.side,
      alignmentBaseline: props.alignmentBaseline,
      midLine: props.midLine,
    }),
    () => <For each={kids.toArray()}>{(child) => (isText(child) ? <TSpan>{String(child)}</TSpan> : (child as JSX.Element))}</For>,
  );
}

/** React Native views inside the drawing, in a box at `x`, `y`. */
export function ForeignObject(props: T.ForeignObjectProps): JSX.Element {
  return svgNode(
    "RNSVGForeignObject",
    props,
    () => ({
      ...common(props, true),
      x: props.x ?? "0%",
      y: props.y ?? "0%",
      width: props.width ?? "100%",
      height: props.height ?? "100%",
    }),
    () => props.children,
  );
}
