import type * as D from "@shopify/react-native-skia/lib/module/dom/types";
import { fitRects, rect2rect } from "@shopify/react-native-skia/lib/module/dom/nodes/datatypes/Fitting";
import type { SkRect } from "@shopify/react-native-skia/lib/module/skia/types";
import type { JSX } from "@solid-native/renderer";
import { element, ElementState, isElement, type Props, type SceneNode } from "./scene";

/**
 * The Skia elements, as react-native-skia's React components (its `renderer/components`): each
 * is a node of its scene graph, with the defaults its component sets. Most are that and nothing
 * more; Group, Mask, BackdropFilter, BackdropBlur and FitBox arrange several nodes, as theirs do.
 */

/** A UI value from @solid-native/animated, as seen here. */
type UIValue<T> = () => T;

/** A prop's value, a UI value, or (for arrays and plain objects) one holding UI values. */
export type WithUI<T> =
  | T
  | UIValue<T>
  | (T extends readonly (infer E)[] ? readonly WithUI<E>[] : T extends { [key: string]: unknown } ? { [K in keyof T]: WithUI<T[K]> } : never);

/**
 * An element's props, as Skia's: each may also be a UI value, or hold some (it then changes on
 * the UI thread, without a new recording), and children are Skia elements.
 */
export type SkiaProps<P> = P extends unknown
  ? { [K in keyof Omit<P, "children">]: WithUI<P[K]> } & { children?: JSX.Element }
  : never;

/** Skia's props for an element whose component gives `D` defaults: those become optional. */
type WithDefaults<P, D extends PropertyKey> = P extends unknown ? Omit<P, D> & Partial<Pick<P, Extract<keyof P, D>>> : never;

/** A component for one node type, with its defaults. */
function node<P, D extends PropertyKey = never>(type: string, defaults?: Record<D, unknown>): (props: SkiaProps<WithDefaults<P, D>>) => JSX.Element {
  return (props) => {
    const state = new ElementState(() => (props as { children?: JSX.Element }).children);
    return element((scene) => [{ type, props: scene.props(state, props as unknown as Props, defaults as Props | undefined), children: scene.nodes(state.children()) }]);
  };
}

// Groups and paints.

export interface GroupProps extends SkiaProps<Omit<D.GroupProps, "layer">> {
  /**
   * Draws the group into a layer, composited when it ends: `true`, a paint (`<Paint>`, whose
   * opacity, blend mode and filters then apply to the group as a whole), or an SkPaint.
   */
  layer?: D.GroupProps["layer"] | JSX.Element;
}

/** Applies its paint props, transform and clip to its children. */
export function Group(props: GroupProps): JSX.Element {
  const state = new ElementState(() => props.children);
  const layer = new ElementState(() => (isLayerElement(props.layer) ? props.layer : undefined));
  return element((scene) => {
    const group: SceneNode = {
      type: "skGroup",
      props: scene.props(state, props as Props, undefined, isLayerElement(props.layer) ? ["layer"] : undefined),
      children: scene.nodes(state.children()),
    };
    if (!isLayerElement(props.layer)) return [group];
    return [{ type: "skLayer", props: {}, children: [...scene.nodes(layer.children()), group] }];
  });
}

/** Whether a Group's layer is an element (`<Paint>`) rather than `true` or an SkPaint. */
function isLayerElement(layer: unknown): boolean {
  return isElement(layer) || (Array.isArray(layer) && layer.some(isElement));
}

export const Paint = node<D.PaintProps>("skPaint");

// Shapes.

export const Fill = node<D.DrawingNodeProps>("skFill");
export const Image = node<D.ImageProps>("skImage");
export const Circle = node<D.CircleProps>("skCircle");
export const Path = node<D.PathProps, "start" | "end">("skPath", { start: 0, end: 1 });
export const Line = node<D.LineProps>("skLine");
export const Oval = node<D.OvalProps>("skOval");
export const Patch = node<D.PatchProps>("skPatch");
export const Points = node<D.PointsProps, "mode">("skPoints", { mode: "points" });
export const Rect = node<D.RectProps>("skRect");
export const RoundedRect = node<D.RoundedRectProps>("skRRect");
export const DiffRect = node<D.DiffRectProps>("skDiffRect");
export const Atlas = node<D.AtlasProps>("skAtlas");
export const Vertices = node<D.VerticesProps, "mode">("skVertices", { mode: "triangles" });
export const Box = node<D.BoxProps>("skBox");
export const BoxShadow = node<D.BoxShadowProps>("skBoxShadow");
export const Picture = node<D.PictureProps>("skPicture");
export const ImageSVG = node<D.ImageSVGProps>("skImageSVG");
export const Skottie = node<D.SkottieProps>("skSkottie");

// Text.

export const Text = node<D.TextProps, "x" | "y">("skText", { x: 0, y: 0 });
export const TextPath = node<D.TextPathProps, "initialOffset">("skTextPath", { initialOffset: 0 });
export const TextBlob = node<D.TextBlobProps, "x" | "y">("skTextBlob", { x: 0, y: 0 });
export const Glyphs = node<D.GlyphsProps, "x" | "y">("skGlyphs", { x: 0, y: 0 });
export const Paragraph = node<D.ParagraphProps>("skParagraph");

// Shaders.

export const Shader = node<D.ShaderProps, "uniforms">("skShader", { uniforms: {} });
export const ImageShader = node<D.ImageShaderProps, "tx" | "ty" | "fit" | "transform">("skImageShader", { tx: "decal", ty: "decal", fit: "none", transform: [] });
export const ColorShader = node<D.ColorProps>("skColorShader");
export const Turbulence = node<D.TurbulenceProps, "seed" | "tileWidth" | "tileHeight">("skTurbulence", { seed: 0, tileWidth: 0, tileHeight: 0 });
export const FractalNoise = node<D.FractalNoiseProps, "seed" | "tileWidth" | "tileHeight">("skFractalNoise", { seed: 0, tileWidth: 0, tileHeight: 0 });
export const LinearGradient = node<D.LinearGradientProps>("skLinearGradient");
export const RadialGradient = node<D.RadialGradientProps>("skRadialGradient");
export const SweepGradient = node<D.SweepGradientProps>("skSweepGradient");
export const TwoPointConicalGradient = node<D.TwoPointConicalGradientProps>("skTwoPointConicalGradient");
/** Blends its children (shaders, or image filters) with `mode`. */
export const Blend = node<D.BlendProps>("skBlend");

// Image filters.

export const ImageFilter = node<D.ImageFilterProps>("skImageFilter");
export const Blur = node<D.BlurImageFilterProps, "mode">("skBlurImageFilter", { mode: "decal" });
export const Offset = node<D.OffsetImageFilterProps, "x" | "y">("skOffsetImageFilter", { x: 0, y: 0 });
export const Shadow = node<D.DropShadowImageFilterProps>("skDropShadowImageFilter");
export const DisplacementMap = node<D.DisplacementMapImageFilterProps>("skDisplacementMapImageFilter");
export const RuntimeShader = node<D.RuntimeShaderImageFilterProps>("skRuntimeShaderImageFilter");
export const Morphology = node<D.MorphologyImageFilterProps, "operator">("skMorphologyImageFilter", { operator: "dilate" });

// Mask filters.

export const BlurMask = node<D.BlurMaskFilterProps, "style" | "respectCTM">("skBlurMaskFilter", { style: "normal", respectCTM: true });

// Color filters.

export const ColorMatrix = node<D.MatrixColorFilterProps>("skMatrixColorFilter");
export const BlendColor = node<D.BlendColorFilterProps>("skBlendColorFilter");
export const Lerp = node<D.LerpColorFilterProps>("skLerpColorFilter");
export const LinearToSRGBGamma = node<D.ChildrenProps>("skLinearToSRGBGammaColorFilter");
export const SRGBToLinearGamma = node<D.ChildrenProps>("skSRGBToLinearGammaColorFilter");
export const LumaColorFilter = node<D.ChildrenProps>("skLumaColorFilter");

/** A color matrix that scales opacity, for `<ColorMatrix matrix={OpacityMatrix(0.5)} />`. */
export const OpacityMatrix = (opacity: number): number[] => [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, opacity, 0];

// Path effects.

export const DiscretePathEffect = node<D.DiscretePathEffectProps, "seed">("skDiscretePathEffect", { seed: 0 });
export const DashPathEffect = node<D.DashPathEffectProps>("skDashPathEffect");
export const Path1DPathEffect = node<D.Path1DPathEffectProps>("skPath1DPathEffect");
export const Path2DPathEffect = node<D.Path2DPathEffectProps>("skPath2DPathEffect");
export const CornerPathEffect = node<D.CornerPathEffectProps>("skCornerPathEffect");
export const SumPathEffect = node<D.ChildrenProps>("skSumPathEffect");
export const Line2DPathEffect = node<D.Line2DPathEffectProps>("skLine2DPathEffect");

// Composites.

export interface MaskProps {
  /** `"alpha"` (default) keeps the children where the mask is opaque; `"luminance"`, where it's light. */
  mode?: "luminance" | "alpha";
  /** Whether the mask also clips (default); without, the mask's own drawing shows where the children don't cover it. */
  clip?: boolean;
  /** What's drawn as the mask. */
  mask: JSX.Element;
  children?: JSX.Element;
}

/** Draws its children through `mask` (react-native-skia's Mask: two layers, blended). */
export function Mask(props: MaskProps): JSX.Element {
  const content = new ElementState(() => props.children);
  const mask = new ElementState(() => props.mask);
  return element((scene) => {
    const paint: SceneNode = {
      type: "skPaint",
      props: { blendMode: props.clip === false ? "dstATop" : "dstIn" },
      children: props.mode === "luminance" ? [{ type: "skLumaColorFilter", props: {}, children: [] }] : [],
    };
    const maskLayer: SceneNode = {
      type: "skLayer",
      props: {},
      children: [paint, { type: "skGroup", props: {}, children: scene.nodes(mask.children()) }],
    };
    return [{ type: "skGroup", props: { layer: true }, children: [...scene.nodes(content.children()), maskLayer] }];
  });
}

export interface BackdropFilterProps extends SkiaProps<Omit<D.GroupProps, "layer">> {
  /** The image filter (or color filter) applied to what's behind the group. */
  filter: JSX.Element;
}

/** Filters what's already drawn behind it (under its clip), then draws its children. */
export function BackdropFilter(props: BackdropFilterProps): JSX.Element {
  const state = new ElementState(() => props.children);
  const filter = new ElementState(() => props.filter);
  return element((scene) => [
    {
      type: "skGroup",
      props: scene.props(state, props as unknown as Props, undefined, ["filter"]),
      children: [{ type: "skBackdropFilter", props: {}, children: scene.nodes(filter.children()) }, ...scene.nodes(state.children())],
    },
  ]);
}

export interface BackdropBlurProps extends SkiaProps<Omit<D.GroupProps, "layer">> {
  /** The blur's radius. */
  blur: number | UIValue<number>;
}

/** Blurs what's already drawn behind it (under its clip), then draws its children. */
export function BackdropBlur(props: BackdropBlurProps): JSX.Element {
  const state = new ElementState(() => props.children);
  return element((scene) => [
    {
      type: "skGroup",
      props: scene.props(state, props as unknown as Props, undefined, ["blur"]),
      children: [
        {
          type: "skBackdropFilter",
          props: {},
          children: [{ type: "skBlurImageFilter", props: scene.props(state, { blur: props.blur, mode: "clamp" }), children: [] }],
        },
        ...scene.nodes(state.children()),
      ],
    },
  ]);
}

export interface FitBoxProps {
  /** How `src` fits in `dst`: `"contain"` (default), `"cover"`, `"fill"`, `"fitHeight"`, `"fitWidth"`, `"none"`, `"scaleDown"`. */
  fit?: D.Fit;
  /** The children's own bounds. */
  src: SkRect;
  /** Where they're drawn. */
  dst: SkRect;
  children?: JSX.Element;
}

/** Scales and moves its children from `src` into `dst`. */
export function FitBox(props: FitBoxProps): JSX.Element {
  const state = new ElementState(() => props.children);
  return element((scene) => [
    { type: "skGroup", props: { transform: fitbox(props.fit ?? "contain", props.src, props.dst) }, children: scene.nodes(state.children()) },
  ]);
}

/** The transform that fits `src` into `dst` (react-native-skia's `fitbox`, without rotation). */
export function fitbox(fit: D.Fit, src: SkRect, dst: SkRect): D.TransformProps["transform"] {
  const rects = fitRects(fit, src, dst);
  return rect2rect(rects.src, rects.dst);
}
