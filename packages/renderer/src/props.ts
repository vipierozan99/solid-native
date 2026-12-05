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

/** `viewName`: a prop (not a style key) of that component; its own color props convert too. */
export function toNativeValue(key: string, value: unknown, viewName?: string): unknown {
  if (value == null) return null;
  if (typeof value === "function") return true;
  if (COLOR_KEYS.has(key) || (viewName !== undefined && componentColorKeys.get(viewName)?.has(key))) return processColor(value);
  return value;
}

/**
 * Declares props of a native component that take colors (`processed: processColor` in its RN
 * view config), beyond the style keys every component has: react-native-screens' header
 * `titleColor`, a third-party view's `tintColor` prop, and so on.
 */
export function registerColorProps(viewName: string, keys: readonly string[]): void {
  let set = componentColorKeys.get(viewName);
  if (!set) componentColorKeys.set(viewName, (set = new Set()));
  for (const key of keys) set.add(key);
}

const componentColorKeys = new Map<string, Set<string>>();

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
