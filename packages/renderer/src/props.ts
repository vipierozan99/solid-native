import normalizeColor from "@react-native/normalize-colors";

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

export function toNativeValue(key: string, value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === "function") return true;
  if (COLOR_KEYS.has(key)) return processColor(value);
  return value;
}

/**
 * Same as RN's `processColor` but always signed: Fabric's C++ reads the int as int64 and
 * masks each channel, so the sign doesn't matter there, while Android's Java view managers
 * need the signed form.
 */
export function processColor(color: unknown): number | null {
  if (typeof color !== "string" && typeof color !== "number") return null;
  const rgba = normalizeColor(color);
  if (typeof rgba !== "number") return null; // TODO: PlatformColor / DynamicColorIOS objects
  return ((rgba << 24) | (rgba >>> 8)) | 0;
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
