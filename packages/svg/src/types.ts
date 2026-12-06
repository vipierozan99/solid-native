import type { HostNode, JSX } from "@solid-native/renderer";

/**
 * Props, as react-native-svg names them (its `types.ts`). A number prop can also take a UI value
 * from `@solid-native/animated` (`createUIValue`, `createUIMemo`, …): it then changes on the UI
 * thread, frame by frame, without JS (docs/svg.md, "Animating").
 */

/** A number, a string with units (`"10"`, `"50%"`), or a UI value. */
export type NumberProp = number | string | UIValue;
/** `@solid-native/animated`'s UI values, seen from here: anything that isn't a number or string. */
export type UIValue = object;
export type NumberArray = NumberProp | readonly NumberProp[];
/** A color (`"red"`, `"#f00"`, `"rgba(…)"`), `"none"`, `"currentColor"`, or a paint server (`"url(#gradient)"`). */
export type Color = string | number;

export interface FillProps {
  fill?: Color;
  fillOpacity?: NumberProp;
  fillRule?: "evenodd" | "nonzero";
}

export interface StrokeProps {
  stroke?: Color;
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

export interface CommonProps extends FillProps, StrokeProps, TransformProps {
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
  ref?: (node: HostNode) => void;
}

export interface SvgProps extends FillProps, StrokeProps, FontProps {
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
  ref?: (node: HostNode) => void;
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
  ref?: (node: HostNode) => void;
}

export interface RadialGradientProps extends GradientProps {
  cx?: NumberProp;
  cy?: NumberProp;
  fx?: NumberProp;
  fy?: NumberProp;
  r?: NumberProp;
  rx?: NumberProp;
  ry?: NumberProp;
  ref?: (node: HostNode) => void;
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
