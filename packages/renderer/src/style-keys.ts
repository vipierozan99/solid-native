import { devWarn } from "./diagnostics";

/**
 * The style keys React Native knows: those of `ReactNativeStyleAttributes.js` (react-native
 * 0.88.1), which Fabric parses for every view. test/style.test.ts checks the list against it.
 */
export const STYLE_KEYS: ReadonlySet<string> = new Set([
  "alignContent", "alignItems", "alignSelf", "aspectRatio", "borderBottomWidth", "borderEndWidth",
  "borderLeftWidth", "borderRightWidth", "borderStartWidth", "borderTopWidth", "boxSizing",
  "columnGap", "borderWidth", "bottom", "direction", "display", "end", "flex", "flexBasis",
  "flexDirection", "flexGrow", "flexShrink", "flexWrap", "gap", "height", "inset", "insetBlock",
  "insetBlockEnd", "insetBlockStart", "insetInline", "insetInlineEnd", "insetInlineStart",
  "justifyContent", "left", "margin", "marginBlock", "marginBlockEnd", "marginBlockStart",
  "marginBottom", "marginEnd", "marginHorizontal", "marginInline", "marginInlineEnd",
  "marginInlineStart", "marginLeft", "marginRight", "marginStart", "marginTop", "marginVertical",
  "maxHeight", "maxWidth", "minHeight", "minWidth", "overflow", "padding", "paddingBlock",
  "paddingBlockEnd", "paddingBlockStart", "paddingBottom", "paddingEnd", "paddingHorizontal",
  "paddingInline", "paddingInlineEnd", "paddingInlineStart", "paddingLeft", "paddingRight",
  "paddingStart", "paddingTop", "paddingVertical", "position", "right", "rowGap", "start", "top",
  "width", "zIndex", "elevation", "shadowColor", "shadowOffset", "shadowOpacity", "shadowRadius",
  "transform", "transformOrigin", "filter", "mixBlendMode", "isolation", "boxShadow",
  "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat",
  "backfaceVisibility", "backgroundColor", "borderBlockColor", "borderBlockEndColor",
  "borderBlockStartColor", "borderBottomColor", "borderBottomEndRadius", "borderBottomLeftRadius",
  "borderBottomRightRadius", "borderBottomStartRadius", "borderColor", "borderCurve",
  "borderEndColor", "borderEndEndRadius", "borderEndStartRadius", "borderLeftColor",
  "borderRadius", "borderRightColor", "borderStartColor", "borderStartEndRadius",
  "borderStartStartRadius", "borderStyle", "borderTopColor", "borderTopEndRadius",
  "borderTopLeftRadius", "borderTopRightRadius", "borderTopStartRadius", "cursor", "opacity",
  "outlineColor", "outlineOffset", "outlineStyle", "outlineWidth", "pointerEvents", "color",
  "fontFamily", "fontSize", "fontStyle", "fontVariant", "fontVariationSettings", "fontWeight",
  "includeFontPadding", "letterSpacing", "lineHeight", "textAlign", "textAlignVertical",
  "textDecorationColor", "textDecorationLine", "textDecorationStyle", "textShadowColor",
  "textShadowOffset", "textShadowRadius", "textTransform", "userSelect", "verticalAlign",
  "writingDirection", "overlayColor", "resizeMode", "tintColor", "objectFit",
]);

/**
 * Dev: a style key React Native doesn't know is dropped by native, as if unset. Says so, once per
 * key, with the key it most likely meant: a typo, or CSS's spelling (`background-color`).
 */
export function checkStyleKey(key: string): void {
  if (STYLE_KEYS.has(key)) return;
  const meant = closestStyleKey(key);
  devWarn("SN_UNKNOWN_STYLE_KEY", `style.${key} isn't a style React Native knows; it's dropped.${meant ? ` Did you mean ${meant}?` : ""}`, { key });
}

/** The known key `key` most likely meant, or undefined. */
export function closestStyleKey(key: string): string | undefined {
  const camel = key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  if (camel !== key && STYLE_KEYS.has(camel)) return camel;
  let best: string | undefined;
  let bestDistance = Math.min(3, Math.floor(key.length / 3) + 1);
  for (const known of STYLE_KEYS) {
    if (known.toLowerCase() === camel.toLowerCase()) return known;
    const distance = editDistance(camel.toLowerCase(), known.toLowerCase(), bestDistance);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = known;
    }
  }
  return best;
}

/** Levenshtein distance, or `limit` once it's that far. */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) >= limit) return limit;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, current[j]!);
    }
    if (rowMin >= limit) return limit;
    previous = current;
  }
  return Math.min(previous[b.length]!, limit);
}
