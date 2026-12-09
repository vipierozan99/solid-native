import type { HostNode, JSX, NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import type { PressProps } from "./press";

export type { PressProps };

/**
 * Props, as react-native-svg names them (its `types.ts`). A number prop can also take a UI value
 * from `@vipierozan99/solid-native-animated` (`createUIValue`, `createUIMemo`, …): it then changes on the UI
 * thread, frame by frame, without JS (docs/svg.md, "Animating").
 */

/** A number, a string with units (`"10"`, `"50%"`), or a UI value. */
export type NumberProp = number | string | UIValue;
/** `@vipierozan99/solid-native-animated`'s UI values, seen from here: anything that isn't a number or string. */
export type UIValue = object;
export type NumberArray = NumberProp | readonly NumberProp[];
/**
 * A color (`"red"`, `"#f00"`, `"rgba(…)"`), `"none"`, `"currentColor"`, or a paint server
 * (`"url(#gradient)"`). In `fill` and `stroke`, also a UI value holding a color.
 */
export type Color = string | number;

export interface FillProps {
  fill?: Color | UIValue;
  fillOpacity?: NumberProp;
  fillRule?: "evenodd" | "nonzero";
}

export interface StrokeProps {
  stroke?: Color | UIValue;
  strokeWidth?: NumberProp;
  strokeOpacity?: NumberProp;
  strokeDasharray?: readonly NumberProp[] | NumberProp | "none";
  strokeDashoffset?: NumberProp;
  strokeLinecap?: "butt" | "square" | "round";
  strokeLinejoin?: "miter" | "bevel" | "round";
  strokeMiterlimit?: NumberProp;
  vectorEffect?: "none" | "non-scaling-stroke" | "nonScalingStroke" | "default" | "inherit" | "uri";
}

/** An SVG transform string (`"rotate(45 50 50)"`), an RN-style transform list, or a matrix. */
export type Transform = string | readonly Record<string, unknown>[] | readonly number[] | Record<string, unknown>;

export interface TransformProps {
  transform?: Transform;
  translate?: NumberArray;
  translateX?: NumberProp;
  translateY?: NumberProp;
  origin?: NumberArray;
  originX?: NumberProp;
  originY?: NumberProp;
  scale?: NumberArray;
  scaleX?: NumberProp;
  scaleY?: NumberProp;
  skew?: NumberArray;
  skewX?: NumberProp;
  skewY?: NumberProp;
  rotation?: NumberProp;
}

export interface FontProps {
  fontStyle?: "normal" | "italic" | "oblique";
  fontVariant?: "normal" | "small-caps";
  fontWeight?: NumberProp;
  fontStretch?: string;
  fontSize?: NumberProp;
  fontFamily?: string;
  textAnchor?: "start" | "middle" | "end";
  textDecoration?: "none" | "underline" | "overline" | "line-through" | "blink";
  letterSpacing?: NumberProp;
  wordSpacing?: NumberProp;
  kerning?: NumberProp;
  fontFeatureSettings?: string;
  fontVariantLigatures?: "normal" | "none";
  fontVariationSettings?: string;
  /** The CSS `font` shorthand (`"bold 16px Roboto"`), or an object of the props above. */
  font?: string | Record<string, unknown>;
}

export interface CommonProps extends FillProps, StrokeProps, TransformProps, PressProps {
  /** The id other elements refer to it by: `url(#id)`, `#id`. */
  id?: string;
  /** Its own opacity (0 to 1), over the whole element. */
  opacity?: NumberProp;
  /** What `currentColor` is in fill and stroke. */
  color?: Color;
  /** `"url(#clip)"`: a ClipPath's id. */
  clipPath?: string;
  clipRule?: "evenodd" | "nonzero";
  /** `"url(#mask)"`: a Mask's id. */
  mask?: string;
  filter?: string;
  marker?: string;
  markerStart?: string;
  markerMid?: string;
  markerEnd?: string;
  display?: "none" | "inline";
  pointerEvents?: "box-none" | "none" | "box-only" | "auto";
  /** Merged under the props, as in react-native-svg: `style={{ fill: "red" }}`. */
  style?: unknown;
  testID?: string;
  accessible?: boolean;
  accessibilityLabel?: string;
  ref?: HostNode | ((node: HostNode) => void);
}

export interface SvgProps extends FillProps, StrokeProps, FontProps, PressProps {
  width?: NumberProp;
  height?: NumberProp;
  /** The drawing's coordinates: `"minX minY width height"`. */
  viewBox?: string;
  /** How the viewBox fits the view: `"xMidYMid meet"` (default), `"none"`, … */
  preserveAspectRatio?: string;
  /** The view's own opacity. */
  opacity?: number | string;
  /** What `currentColor` is in the drawing. */
  color?: Color;
  /** The native view's style: layout, background, transform, … */
  style?: unknown;
  testID?: string;
  pointerEvents?: "box-none" | "none" | "box-only" | "auto";
  accessible?: boolean;
  accessibilityLabel?: string;
  focusable?: boolean;
  ref?: HostNode | ((node: HostNode) => void);
  children?: JSX.Element;
}

export interface GProps extends CommonProps, FontProps {
  x?: NumberProp;
  y?: NumberProp;
  children?: JSX.Element;
}

export interface PathProps extends CommonProps {
  /** The path data: `"M10 10 L90 90 Z"`. */
  d?: string | UIValue;
}

export interface RectProps extends CommonProps {
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  rx?: NumberProp;
  ry?: NumberProp;
}

export interface CircleProps extends CommonProps {
  cx?: NumberProp;
  cy?: NumberProp;
  r?: NumberProp;
}

export interface EllipseProps extends CommonProps {
  cx?: NumberProp;
  cy?: NumberProp;
  rx?: NumberProp;
  ry?: NumberProp;
}

export interface LineProps extends CommonProps {
  x1?: NumberProp;
  y1?: NumberProp;
  x2?: NumberProp;
  y2?: NumberProp;
}

export interface PolyProps extends CommonProps {
  /** `"0,0 10,0 10,10"`, or a list of numbers. */
  points?: string | readonly (number | string)[];
}

export interface ClipPathProps extends CommonProps {
  children?: JSX.Element;
}

export type Units = "objectBoundingBox" | "userSpaceOnUse";

export interface MaskProps extends CommonProps {
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  maskUnits?: Units;
  maskContentUnits?: Units;
  maskType?: "luminance" | "alpha";
  children?: JSX.Element;
}

export interface UseProps extends CommonProps {
  /** `"#id"`: the element to draw again. */
  href?: string;
  xlinkHref?: string;
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
}

export interface StopProps {
  /** Where on the gradient: 0 to 1, or `"50%"`. */
  offset?: number | string;
  stopColor?: Color;
  stopOpacity?: number | string;
  style?: unknown;
}

export interface GradientProps extends TransformProps {
  /** The id fills and strokes use: `fill="url(#id)"`. Needed. */
  id?: string;
  gradientUnits?: Units;
  gradientTransform?: Transform;
  /** `Stop`s. */
  children?: JSX.Element;
}

export interface LinearGradientProps extends GradientProps {
  x1?: NumberProp;
  y1?: NumberProp;
  x2?: NumberProp;
  y2?: NumberProp;
  ref?: HostNode | ((node: HostNode) => void);
}

export interface RadialGradientProps extends GradientProps {
  cx?: NumberProp;
  cy?: NumberProp;
  fx?: NumberProp;
  fy?: NumberProp;
  r?: NumberProp;
  rx?: NumberProp;
  ry?: NumberProp;
  ref?: HostNode | ((node: HostNode) => void);
}

export interface TextProps extends CommonProps, FontProps {
  x?: NumberArray;
  y?: NumberArray;
  dx?: NumberArray;
  dy?: NumberArray;
  rotate?: NumberArray;
  inlineSize?: NumberProp;
  baselineShift?: NumberProp;
  verticalAlign?: NumberProp;
  alignmentBaseline?: string;
  children?: JSX.Element;
}

export interface ViewBoxProps {
  viewBox?: string;
  preserveAspectRatio?: string;
}

export interface SymbolProps extends ViewBoxProps {
  id?: string;
  ref?: HostNode | ((node: HostNode) => void);
  children?: JSX.Element;
}

export interface PatternProps extends TransformProps, ViewBoxProps {
  id?: string;
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  patternUnits?: Units;
  patternContentUnits?: Units;
  patternTransform?: Transform;
  ref?: HostNode | ((node: HostNode) => void);
  children?: JSX.Element;
}

export interface MarkerProps extends ViewBoxProps {
  id?: string;
  refX?: NumberProp;
  refY?: NumberProp;
  markerWidth?: NumberProp;
  markerHeight?: NumberProp;
  markerUnits?: "strokeWidth" | "userSpaceOnUse";
  /** `"auto"`, `"auto-start-reverse"`, or an angle. */
  orient?: "auto" | "auto-start-reverse" | NumberProp;
  ref?: HostNode | ((node: HostNode) => void);
  children?: JSX.Element;
}

export interface ImageProps extends CommonProps {
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  /** `require("./a.png")`, `{ uri }`, or a URL. */
  href?: number | string | { uri: string };
  xlinkHref?: number | string | { uri: string };
  preserveAspectRatio?: string;
  onLoad?: (event: NativeSyntheticEvent<{ source: { width: number; height: number; uri: string } }>) => void;
}

export interface TextPathProps extends CommonProps {
  /** `"#id"`: the path to follow. */
  href?: string;
  xlinkHref?: string;
  startOffset?: NumberProp;
  method?: "align" | "stretch";
  spacing?: "auto" | "exact";
  side?: "left" | "right";
  alignmentBaseline?: string;
  midLine?: "sharp" | "smooth";
  children?: JSX.Element;
}

export interface ForeignObjectProps extends CommonProps {
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  children?: JSX.Element;
}

export interface FilterProps {
  /** The id elements use: `filter="url(#id)"`. */
  id?: string;
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  filterUnits?: Units;
  primitiveUnits?: Units;
  ref?: HostNode | ((node: HostNode) => void);
  children?: JSX.Element;
}

export interface FilterPrimitiveProps {
  x?: NumberProp;
  y?: NumberProp;
  width?: NumberProp;
  height?: NumberProp;
  /** The name later primitives read this one's output by (`in`). */
  result?: string;
  ref?: HostNode | ((node: HostNode) => void);
}

/** `SourceGraphic`, `SourceAlpha`, or an earlier primitive's `result`. */
export type FilterInput = string;

export interface FeBlendProps extends FilterPrimitiveProps {
  in?: FilterInput;
  in2?: FilterInput;
  mode?: "normal" | "multiply" | "screen" | "darken" | "lighten";
}

export interface FeColorMatrixProps extends FilterPrimitiveProps {
  in?: FilterInput;
  type?: "matrix" | "saturate" | "hueRotate" | "luminanceToAlpha";
  values?: readonly (number | string)[] | number | string;
}

export interface FeCompositeProps extends FilterPrimitiveProps {
  in?: FilterInput;
  in2?: FilterInput;
  operator?: "over" | "in" | "out" | "atop" | "xor" | "arithmetic";
  k1?: number | string;
  k2?: number | string;
  k3?: number | string;
  k4?: number | string;
}

export interface FeFloodProps extends FilterPrimitiveProps {
  floodColor?: Color;
  floodOpacity?: number | string;
}

export interface FeGaussianBlurProps extends FilterPrimitiveProps {
  in?: FilterInput;
  stdDeviation?: number | string | readonly (number | string)[];
  edgeMode?: "duplicate" | "wrap" | "none";
}

export interface FeOffsetProps extends FilterPrimitiveProps {
  in?: FilterInput;
  dx?: NumberProp;
  dy?: NumberProp;
}

export interface FeMergeProps extends FilterPrimitiveProps {
  /** `FeMergeNode`s. */
  children?: JSX.Element;
}

export interface FeMergeNodeProps {
  in?: FilterInput;
}

export interface FeDropShadowProps extends FilterPrimitiveProps {
  in?: FilterInput;
  stdDeviation?: number | string;
  dx?: NumberProp;
  dy?: NumberProp;
  floodColor?: Color;
  floodOpacity?: number | string;
}
