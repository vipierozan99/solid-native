import normalizeColor from "@react-native/normalize-colors";
import processColorRN from "react-native/Libraries/StyleSheet/processColor";
import { devWarn } from "./diagnostics";
import { STYLE_PROCESSORS } from "./style";

/**
 * Converts a JS prop value into what Fabric's prop parsers expect, mirroring what
 * ReactFabric's attribute payload does (`ReactNativeAttributePayload` + view configs):
 * `style` is flattened into top-level keys, functions become `true` (native only needs to
 * know a handler exists, e.g. `onLayout`), and colors become ARGB ints.
 */
export function flattenStyle(style: unknown, out: Record<string, unknown> = {}): Record<string, unknown> {
  if (Array.isArray(style)) {
    for (const s of style) flattenStyle(s, out);
  } else if (style && typeof style === "object") {
    Object.assign(out, style);
  }
  return out;
}

/** A style key's value as Fabric takes it: colors as ints, CSS-like strings as RN's view config converts them. */
export function toNativeStyleValue(key: string, value: unknown): unknown {
  if (value == null) return null;
  const process = STYLE_PROCESSORS[key];
  if (process) return process(value as never) ?? null;
  if (COLOR_KEYS.has(key)) return colorProp(key, value);
  return value;
}

/** `viewName`: a prop (not a style key) of that component; its {@link registerViewProps} apply. */
export function toNativeValue(key: string, value: unknown, viewName?: string): unknown {
  const config = viewName === undefined ? undefined : viewProps.get(viewName);
  if (config?.process && value != null) value = config.process(key, value);
  if (value == null) return null;
  if (typeof value === "function") return true;
  if (COLOR_KEYS.has(key) || config?.colors.has(key)) return colorProp(key, value);
  return value;
}

/** A color prop or style key's value for native. Dev warns about one native can't read: it draws nothing. */
function colorProp(key: string, value: unknown): unknown {
  const color = processColor(value);
  if (color === null && value != null) {
    const shown = typeof value === "string" ? `"${value}"` : typeof value === "object" ? JSON.stringify(value) : String(value);
    devWarn("SN_INVALID_COLOR", `${key}: ${shown} isn't a color; it's dropped, as if unset.`, { key: shown, data: { key, value } });
  }
  return color;
}

export interface ViewPropsConfig {
  /**
   * Props that take a color (`processed: processColor` in the component's RN view config),
   * beyond the style keys every component has: react-native-screens' header `titleColor`, a
   * third-party view's `tintColor` prop, and so on.
   */
  colors?: readonly string[];
  /** Converts a prop's value (not a style's) before it goes to native, like a view config's `process`. */
  process?: (key: string, value: unknown) => unknown;
}

/** Declares how a native component's own props convert. Adds to what was declared before. */
export function registerViewProps(viewName: string, config: ViewPropsConfig): void {
  let entry = viewProps.get(viewName);
  if (!entry) viewProps.set(viewName, (entry = { colors: new Set() }));
  for (const key of config.colors ?? []) entry.colors.add(key);
  if (config.process) entry.process = config.process;
}

const viewProps = new Map<string, { colors: Set<string>; process?: (key: string, value: unknown) => unknown }>();

/**
 * Same as RN's `processColor` but always signed: Fabric's C++ reads the int as int64 and
 * masks each channel, so the sign doesn't matter there, while Android's Java view managers
 * need the signed form.
 */
export function processColor(color: unknown): number | object | null {
  // `PlatformColor`/`DynamicColorIOS` objects: RN's turns them into what native reads.
  if (color !== null && typeof color === "object") return (processColorRN(color) as object | null | undefined) ?? null;
  if (typeof color === "number") return toArgb(normalizeColor(color));
  if (typeof color !== "string") return null;
  // A style's colors are mostly the same few strings, parsed on every mount: about 2.5 µs each
  // on Hermes (docs/styling.md). Capped, for colors made per frame (`rgba(${…})`).
  let argb = colorCache.get(color);
  if (argb === undefined) {
    if (colorCache.size >= COLOR_CACHE_SIZE) colorCache.clear();
    colorCache.set(color, (argb = toArgb(normalizeColor(color))));
  }
  return argb;
}

const COLOR_CACHE_SIZE = 512;
const colorCache = new Map<string, number | null>();

function toArgb(rgba: number | object | null): number | null {
  return typeof rgba === "number" ? ((rgba << 24) | (rgba >>> 8)) | 0 : null;
}

// From RN's ReactNativeStyleAttributes: the style keys processed with `processColor`.
const COLOR_KEYS = new Set([
  "backgroundColor",
  "borderBlockColor",
  "borderBlockEndColor",
  "borderBlockStartColor",
  "borderBottomColor",
  "borderColor",
  "borderEndColor",
  "borderLeftColor",
  "borderRightColor",
  "borderStartColor",
  "borderTopColor",
  "color",
  "cursorColor",
  "outlineColor",
  "overlayColor",
  "placeholderTextColor",
  "selectionColor",
  "selectionHandleColor",
  "shadowColor",
  "textDecorationColor",
  "textShadowColor",
  "tintColor",
  "underlineColorAndroid",
]);
