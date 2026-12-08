import { devWarn, isUIValue } from "@vipierozan99/solid-native-renderer";
import { holdsUI, TRANSFORM_KEYS, uiBrush, uiMatrix } from "./ui";
// react-native-svg's own prop extraction (no React), as its package ships it compiled
// (lib/module). Typed by ./react-native-svg.d.ts.
import extractFill from "react-native-svg/lib/module/lib/extract/extractFill";
import extractStroke from "react-native-svg/lib/module/lib/extract/extractStroke";
import extractTransform from "react-native-svg/lib/module/lib/extract/extractTransform";
import extractOpacity from "react-native-svg/lib/module/lib/extract/extractOpacity";
import extractViewBox from "react-native-svg/lib/module/lib/extract/extractViewBox";
import extractPolyPoints from "react-native-svg/lib/module/lib/extract/extractPolyPoints";
import extractLengthList from "react-native-svg/lib/module/lib/extract/extractLengthList";

export { extractOpacity, extractViewBox, extractPolyPoints, extractLengthList, extractTransform };

export type Props = Record<string, unknown>;

/** `url(#id)` or `#id` → `id`. */
const idPattern = /#([^)]+)'?\)?$/;

export function idOf(prop: string, value: unknown): string | undefined {
  if (!value) return undefined;
  const matched = String(value).match(idPattern);
  if (!matched) {
    devWarn("SN_INVALID_SVG_PROP", `Invalid \`${prop}\` prop, expected a reference like "url(#id)", but got: "${String(value)}"`, { key: `${prop}=${String(value)}` });
    return undefined;
  }
  return matched[1];
}

/**
 * Props that may hold UI values (`@vipierozan99/solid-native-animated`): they go to native untouched, so the
 * renderer sends them to the UI thread, instead of through extraction, which would read them as
 * numbers. The inherited ones are named in `propList`, as extraction would.
 */
const UI_PASSTHROUGH: Record<string, boolean> = {
  opacity: false,
  strokeWidth: true,
  strokeOpacity: true,
  fillOpacity: true,
  strokeDashoffset: true,
  strokeMiterlimit: true,
};

/** A node's `style` (an object or an array of them) merged under its props, as react-native-svg does. */
export function propsAndStyles(props: Props): Props {
  const style = props.style;
  if (!style) return props;
  const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : style;
  return { ...(flat as Props), ...props };
}

/**
 * The native props every SVG node shares (react-native-svg's `extractProps`, without its touch
 * responder): fill, stroke, transform (`matrix`), opacity, references to clip paths, masks,
 * markers and filters, and `propList` (the props the node sets itself, not inherited).
 */
export function extractCommon(input: Props): Props {
  const props: Props = { ...input };
  const passthrough: Props = {};
  for (const key in UI_PASSTHROUGH) {
    if (isUIValue(props[key])) {
      passthrough[key] = props[key];
      delete props[key];
    }
  }
  // Colors and transforms in UI values: converted on the UI thread instead (./ui.ts).
  const brushes: Props = {};
  for (const key of ["fill", "stroke"]) {
    if (isUIValue(props[key])) {
      brushes[key] = props[key];
      delete props[key];
    }
  }
  let uiTransform: Props | null = null;
  if (TRANSFORM_KEYS.some((key) => holdsUI(props[key]))) {
    uiTransform = {};
    for (const key of TRANSFORM_KEYS) {
      if (props[key] != null) uiTransform[key] = props[key];
      delete props[key];
    }
  }
  const out: Props = {};
  const inherited: string[] = [];
  extractFill(out, props, inherited);
  extractStroke(out, props, inherited);
  for (const key in brushes) {
    out[key] = uiBrush(key, brushes[key]);
    inherited.push(key);
  }
  for (const key in passthrough) {
    out[key] = passthrough[key];
    if (UI_PASSTHROUGH[key]) inherited.push(key);
  }
  if (props.color != null) out.color = props.color;
  if (inherited.length) out.propList = inherited;
  const matrix = uiTransform ? uiMatrix(uiTransform) : extractTransform(props);
  if (matrix !== null) out.matrix = matrix;
  if (props.opacity != null) out.opacity = extractOpacity(props.opacity as number);
  if (props.display != null) out.display = props.display === "none" ? "none" : undefined;
  const marker = props.marker;
  out.markerStart = idOf("markerStart", props.markerStart ?? marker);
  out.markerMid = idOf("markerMid", props.markerMid ?? marker);
  out.markerEnd = idOf("markerEnd", props.markerEnd ?? marker);
  if (props.id != null) out.name = String(props.id);
  if (props.testID != null) out.testID = props.testID;
  if (props.accessibilityLabel != null) out.accessibilityLabel = props.accessibilityLabel;
  if (props.accessible) out.accessible = props.accessible;
  if (props.clipRule) out.clipRule = props.clipRule === "evenodd" ? 0 : 1;
  out.clipPath = idOf("clipPath", props.clipPath);
  out.mask = idOf("mask", props.mask);
  out.filter = idOf("filter", props.filter);
  if (props.pointerEvents != null) out.pointerEvents = props.pointerEvents;
  return out;
}

const fontRegExp =
  /^\s*((?:(?:normal|bold|italic)\s+)*)(?:(\d+(?:\.\d+)?(?:%|px|em|pt|pc|mm|cm|in]))*(?:\s*\/.*?)?\s+)?\s*"?([^"]*)/i;

function firstFamily(family: unknown): string | undefined {
  return typeof family === "string"
    ? family.split(/\s*,\s*/g)[0]!.replace(/^[\s"']*/, "").replace(/[\s"']*$/, "")
    : undefined;
}

function parseFont(font: string): Props | null {
  const match = fontRegExp.exec(font);
  if (!match) return null;
  return {
    fontSize: match[2] || 12,
    fontWeight: /bold/.test(match[1]!) ? "bold" : "normal",
    fontStyle: /italic/.test(match[1]!) ? "italic" : "normal",
    fontFamily: firstFamily(match[3]),
  };
}

const FONT_KEYS = [
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "fontFamily",
  "textAnchor",
  "textDecoration",
  "letterSpacing",
  "wordSpacing",
  "kerning",
  "fontFeatureSettings",
  "fontVariantLigatures",
  "fontVariationSettings",
] as const;

/** The `font` native prop: the `font` shorthand (a string or an object), then each font prop over it. */
export function extractFont(props: Props): Props {
  const base = typeof props.font === "string" ? parseFont(props.font) : (props.font as Props | undefined);
  const own: Props = {};
  for (const key of FONT_KEYS) {
    const value = key === "fontFamily" ? firstFamily(props.fontFamily) : props[key];
    if (value != null) own[key] = value;
  }
  return { ...base, ...own };
}

const percent = /^([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(%?)$/;

/** A stop's offset: a number, or a string like `"0.5"` or `"50%"`. */
export function offsetOf(value: unknown): number {
  if (typeof value === "number") return value;
  const matched = typeof value === "string" && value.match(percent);
  if (!matched) {
    devWarn("SN_INVALID_SVG_PROP", `"${String(value)}" is not a valid number or percentage string.`, { key: `length=${String(value)}` });
    return 0;
  }
  return matched[2] ? +matched[1]! / 100 : +matched[1]!;
}

export const units: Record<string, number> = { objectBoundingBox: 0, userSpaceOnUse: 1 };
