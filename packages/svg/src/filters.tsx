import { children as resolveChildren } from "solid-js";
import { extractOpacity, type Props } from "./extract";
import extractBrush from "react-native-svg/lib/module/lib/extract/extractBrush";
import { processColor, type JSX } from "@vipierozan99/solid-native-renderer";
import { svgNode } from "./node";
import type * as T from "./types";

/**
 * Filters, used by an element's `filter="url(#id)"`: the primitives react-native-svg 15.16
 * draws natively. Ported from its filter elements and `extractFilter.ts` (which imports React).
 */

/** A filter: its primitives run in order, each reading `in` (or the last result) and naming its `result`. */
export function Filter(props: T.FilterProps): JSX.Element {
  return svgNode(
    "RNSVGFilter",
    props,
    () => ({
      name: props.id,
      x: props.x ?? "-10%",
      y: props.y ?? "-10%",
      width: props.width ?? "120%",
      height: props.height ?? "120%",
      filterUnits: props.filterUnits ?? "objectBoundingBox",
      primitiveUnits: props.primitiveUnits ?? "userSpaceOnUse",
    }),
    () => props.children,
  );
}

/** The props every primitive has: its subregion and the name of its result. */
const primitive = (props: T.FilterPrimitiveProps): Props => ({
  x: props.x,
  y: props.y,
  width: props.width,
  height: props.height,
  result: props.result,
});

const input = (props: { in?: string }): Props => (props.in ? { in1: props.in } : {});

/** Blends `in` over `in2` with `mode` (`normal`, `multiply`, `screen`, `darken`, `lighten`). */
export function FeBlend(props: T.FeBlendProps): JSX.Element {
  return svgNode("RNSVGFeBlend", props, () => ({
    ...primitive(props),
    ...input(props),
    ...(props.in2 ? { in2: props.in2 } : {}),
    mode: props.mode ?? "normal",
  }));
}

/** Changes colors by a matrix (`type="matrix"`), or `saturate`, `hueRotate`, `luminanceToAlpha`. */
export function FeColorMatrix(props: T.FeColorMatrixProps): JSX.Element {
  return svgNode("RNSVGFeColorMatrix", props, () => {
    const values = props.values ?? "";
    return {
      ...primitive(props),
      ...input(props),
      values: Array.isArray(values)
        ? values.map((n) => (typeof n === "number" ? n : parseFloat(n)))
        : typeof values === "number"
          ? [values]
          : String(values)
              .split(/\s+/)
              .map(parseFloat)
              .filter((n) => !isNaN(n)),
      type: props.type ?? "matrix",
    };
  });
}

/** Combines `in` and `in2` with a Porter-Duff `operator`, or `arithmetic` with `k1` to `k4`. */
export function FeComposite(props: T.FeCompositeProps): JSX.Element {
  return svgNode("RNSVGFeComposite", props, () => ({
    ...primitive(props),
    in1: props.in ?? "",
    in2: props.in2 ?? "",
    operator1: props.operator ?? "over",
    k1: Number(props.k1 ?? 0) || 0,
    k2: Number(props.k2 ?? 0) || 0,
    k3: Number(props.k3 ?? 0) || 0,
    k4: Number(props.k4 ?? 0) || 0,
  }));
}

/** Fills the subregion with `floodColor` at `floodOpacity`. */
export function FeFlood(props: T.FeFloodProps): JSX.Element {
  return svgNode("RNSVGFeFlood", props, () => {
    const color = props.floodColor ?? "black";
    return {
      ...primitive(props),
      floodColor: !color && typeof color !== "number" ? { type: 0, payload: processColor("black") } : extractBrush(color),
      floodOpacity: extractOpacity(props.floodOpacity ?? 1),
    };
  });
}

/** Blurs `in` by `stdDeviation` (one number, or `"x y"`, or `[x, y]`). */
export function FeGaussianBlur(props: T.FeGaussianBlurProps): JSX.Element {
  return svgNode("RNSVGFeGaussianBlur", props, () => {
    const deviation = props.stdDeviation ?? 0;
    const [x, y] = Array.isArray(deviation)
      ? deviation
      : typeof deviation === "string" && /\s/.test(deviation.trim())
        ? deviation.trim().split(/\s+/)
        : [deviation, deviation];
    return {
      ...primitive(props),
      ...input(props),
      stdDeviationX: Number(x) || 0,
      stdDeviationY: Number(y) || 0,
      edgeMode: props.edgeMode ?? "none",
    };
  });
}

/** Moves `in` by `dx`, `dy`. */
export function FeOffset(props: T.FeOffsetProps): JSX.Element {
  return svgNode("RNSVGFeOffset", props, () => ({
    ...primitive(props),
    ...input(props),
    dx: props.dx ?? 0,
    dy: props.dy ?? 0,
  }));
}

const MERGE_NODE = Symbol("FeMergeNode");

/** One layer of a `FeMerge`: the result named `in` (the previous result when unset). Draws nothing itself. */
export function FeMergeNode(props: T.FeMergeNodeProps): JSX.Element {
  return { [MERGE_NODE]: props } as unknown as JSX.Element;
}

/** Draws its `FeMergeNode`s' inputs one over the other. */
export function FeMerge(props: T.FeMergeProps): JSX.Element {
  const nodes = resolveChildren(() => props.children);
  return svgNode("RNSVGFeMerge", props, () => ({
    ...primitive(props),
    nodes: nodes
      .toArray()
      .filter((child): child is never => typeof child === "object" && child !== null && MERGE_NODE in child)
      .map((child) => (child as { [MERGE_NODE]: T.FeMergeNodeProps })[MERGE_NODE].in ?? ""),
  }));
}

/** A blurred, offset, colored copy under the input: react-native-svg's, built from the primitives above. */
export function FeDropShadow(props: T.FeDropShadowProps): JSX.Element {
  const source = () => props.in ?? "SourceGraphic";
  return (
    <>
      <FeGaussianBlur in={source()} stdDeviation={props.stdDeviation} />
      <FeOffset dx={props.dx} dy={props.dy} result="offsetblur" />
      <FeFlood floodColor={props.floodColor} floodOpacity={props.floodOpacity} />
      <FeComposite in2="offsetblur" operator="in" />
      <FeMerge result={props.result}>
        <FeMergeNode />
        <FeMergeNode in={source()} />
      </FeMerge>
    </>
  );
}
