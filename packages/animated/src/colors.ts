/**
 * Colors on the UI runtime: what RN's `processColor` does on JS (`@react-native/normalize-colors`
 * and the renderer's `processColor`), as worklets, for UI-owned color props and
 * {@link interpolateColor}.
 */

/** The style keys RN processes as colors (ReactNativeStyleAttributes), as the renderer does. */
export const COLOR_PROPS: Record<string, true> = {
  backgroundColor: true,
  borderBlockColor: true,
  borderBlockEndColor: true,
  borderBlockStartColor: true,
  borderBottomColor: true,
  borderColor: true,
  borderEndColor: true,
  borderLeftColor: true,
  borderRightColor: true,
  borderStartColor: true,
  borderTopColor: true,
  color: true,
  outlineColor: true,
  overlayColor: true,
  shadowColor: true,
  textDecorationColor: true,
  textShadowColor: true,
  tintColor: true,
};

// CSS named colors, as 0xRRGGBBAA (from @react-native/normalize-colors).
const NAMED: Record<string, number> = {
  transparent: 0x00000000,
  aliceblue: 0xf0f8ffff,
  antiquewhite: 0xfaebd7ff,
  aqua: 0x00ffffff,
  aquamarine: 0x7fffd4ff,
  azure: 0xf0ffffff,
  beige: 0xf5f5dcff,
  bisque: 0xffe4c4ff,
  black: 0x000000ff,
  blanchedalmond: 0xffebcdff,
  blue: 0x0000ffff,
  blueviolet: 0x8a2be2ff,
  brown: 0xa52a2aff,
  burlywood: 0xdeb887ff,
  burntsienna: 0xea7e5dff,
  cadetblue: 0x5f9ea0ff,
  chartreuse: 0x7fff00ff,
  chocolate: 0xd2691eff,
  coral: 0xff7f50ff,
  cornflowerblue: 0x6495edff,
  cornsilk: 0xfff8dcff,
  crimson: 0xdc143cff,
  cyan: 0x00ffffff,
  darkblue: 0x00008bff,
  darkcyan: 0x008b8bff,
  darkgoldenrod: 0xb8860bff,
  darkgray: 0xa9a9a9ff,
  darkgreen: 0x006400ff,
  darkgrey: 0xa9a9a9ff,
  darkkhaki: 0xbdb76bff,
  darkmagenta: 0x8b008bff,
  darkolivegreen: 0x556b2fff,
  darkorange: 0xff8c00ff,
  darkorchid: 0x9932ccff,
  darkred: 0x8b0000ff,
  darksalmon: 0xe9967aff,
  darkseagreen: 0x8fbc8fff,
  darkslateblue: 0x483d8bff,
  darkslategray: 0x2f4f4fff,
  darkslategrey: 0x2f4f4fff,
  darkturquoise: 0x00ced1ff,
  darkviolet: 0x9400d3ff,
  deeppink: 0xff1493ff,
  deepskyblue: 0x00bfffff,
  dimgray: 0x696969ff,
  dimgrey: 0x696969ff,
  dodgerblue: 0x1e90ffff,
  firebrick: 0xb22222ff,
  floralwhite: 0xfffaf0ff,
  forestgreen: 0x228b22ff,
  fuchsia: 0xff00ffff,
  gainsboro: 0xdcdcdcff,
  ghostwhite: 0xf8f8ffff,
  gold: 0xffd700ff,
  goldenrod: 0xdaa520ff,
  gray: 0x808080ff,
  green: 0x008000ff,
  greenyellow: 0xadff2fff,
  grey: 0x808080ff,
  honeydew: 0xf0fff0ff,
  hotpink: 0xff69b4ff,
  indianred: 0xcd5c5cff,
  indigo: 0x4b0082ff,
  ivory: 0xfffff0ff,
  khaki: 0xf0e68cff,
  lavender: 0xe6e6faff,
  lavenderblush: 0xfff0f5ff,
  lawngreen: 0x7cfc00ff,
  lemonchiffon: 0xfffacdff,
  lightblue: 0xadd8e6ff,
  lightcoral: 0xf08080ff,
  lightcyan: 0xe0ffffff,
  lightgoldenrodyellow: 0xfafad2ff,
  lightgray: 0xd3d3d3ff,
  lightgreen: 0x90ee90ff,
  lightgrey: 0xd3d3d3ff,
  lightpink: 0xffb6c1ff,
  lightsalmon: 0xffa07aff,
  lightseagreen: 0x20b2aaff,
  lightskyblue: 0x87cefaff,
  lightslategray: 0x778899ff,
  lightslategrey: 0x778899ff,
  lightsteelblue: 0xb0c4deff,
  lightyellow: 0xffffe0ff,
  lime: 0x00ff00ff,
  limegreen: 0x32cd32ff,
  linen: 0xfaf0e6ff,
  magenta: 0xff00ffff,
  maroon: 0x800000ff,
  mediumaquamarine: 0x66cdaaff,
  mediumblue: 0x0000cdff,
  mediumorchid: 0xba55d3ff,
  mediumpurple: 0x9370dbff,
  mediumseagreen: 0x3cb371ff,
  mediumslateblue: 0x7b68eeff,
  mediumspringgreen: 0x00fa9aff,
  mediumturquoise: 0x48d1ccff,
  mediumvioletred: 0xc71585ff,
  midnightblue: 0x191970ff,
  mintcream: 0xf5fffaff,
  mistyrose: 0xffe4e1ff,
  moccasin: 0xffe4b5ff,
  navajowhite: 0xffdeadff,
  navy: 0x000080ff,
  oldlace: 0xfdf5e6ff,
  olive: 0x808000ff,
  olivedrab: 0x6b8e23ff,
  orange: 0xffa500ff,
  orangered: 0xff4500ff,
  orchid: 0xda70d6ff,
  palegoldenrod: 0xeee8aaff,
  palegreen: 0x98fb98ff,
  paleturquoise: 0xafeeeeff,
  palevioletred: 0xdb7093ff,
  papayawhip: 0xffefd5ff,
  peachpuff: 0xffdab9ff,
  peru: 0xcd853fff,
  pink: 0xffc0cbff,
  plum: 0xdda0ddff,
  powderblue: 0xb0e0e6ff,
  purple: 0x800080ff,
  rebeccapurple: 0x663399ff,
  red: 0xff0000ff,
  rosybrown: 0xbc8f8fff,
  royalblue: 0x4169e1ff,
  saddlebrown: 0x8b4513ff,
  salmon: 0xfa8072ff,
  sandybrown: 0xf4a460ff,
  seagreen: 0x2e8b57ff,
  seashell: 0xfff5eeff,
  sienna: 0xa0522dff,
  silver: 0xc0c0c0ff,
  skyblue: 0x87ceebff,
  slateblue: 0x6a5acdff,
  slategray: 0x708090ff,
  slategrey: 0x708090ff,
  snow: 0xfffafaff,
  springgreen: 0x00ff7fff,
  steelblue: 0x4682b4ff,
  tan: 0xd2b48cff,
  teal: 0x008080ff,
  thistle: 0xd8bfd8ff,
  tomato: 0xff6347ff,
  turquoise: 0x40e0d0ff,
  violet: 0xee82eeff,
  wheat: 0xf5deb3ff,
  white: 0xffffffff,
  whitesmoke: 0xf5f5f5ff,
  yellow: 0xffff00ff,
  yellowgreen: 0x9acd32ff,
};

/**
 * A CSS color as 0xRRGGBBAA (unsigned), like `normalizeColor`, or null. Numbers are taken as
 * already in that form. Strings: hex (#rgb, #rgba, #rrggbb, #rrggbbaa), `rgb()`/`rgba()` and
 * `hsl()`/`hsla()` with commas or spaces (and `/ alpha`), and named colors.
 */
export function parseColor(color: unknown): number | null {
  "worklet";
  if (typeof color === "number") {
    return color >>> 0 === color && color <= 0xffffffff ? color : null;
  }
  if (typeof color !== "string") return null;
  const text = color.trim().toLowerCase();
  const named = NAMED[text];
  if (named !== undefined) return named;
  if (text[0] === "#") {
    const hex = text.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      let full = "";
      for (const digit of hex) full += digit + digit;
      return parseInt(hex.length === 3 ? full + "ff" : full, 16) >>> 0;
    }
    if (hex.length === 6) return parseInt(hex + "ff", 16) >>> 0;
    if (hex.length === 8) return parseInt(hex, 16) >>> 0;
    return null;
  }
  const match = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(text);
  if (!match) return null;
  const kind = match[1]!;
  const parts = match[2]!.split(/[\s,/]+/).filter((part) => part.length > 0);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const alphaPart = parts[3];
  let alpha = 1;
  if (alphaPart !== undefined) {
    alpha = alphaPart.endsWith("%") ? parseFloat(alphaPart) / 100 : parseFloat(alphaPart);
  }
  let r: number, g: number, b: number;
  if (kind[0] === "r") {
    const channel = (part: string) => (part.endsWith("%") ? (parseFloat(part) * 255) / 100 : parseFloat(part));
    r = channel(parts[0]!);
    g = channel(parts[1]!);
    b = channel(parts[2]!);
  } else {
    const h = (((parseFloat(parts[0]!) % 360) + 360) % 360) / 360;
    const s = parseFloat(parts[1]!) / 100;
    const l = parseFloat(parts[2]!) / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue = (t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    r = hue(h + 1 / 3) * 255;
    g = hue(h) * 255;
    b = hue(h - 1 / 3) * 255;
  }
  if ([r, g, b, alpha].some((n) => Number.isNaN(n))) return null;
  const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return ((clamp255(r) << 24) | (clamp255(g) << 16) | (clamp255(b) << 8) | clamp255(alpha * 255)) >>> 0;
}

/**
 * What Fabric takes for a color prop: signed ARGB (see the renderer's `processColor`). A worklet:
 * for native props that hold a color inside a struct (@vipierozan99/solid-native-svg's brushes). Null when
 * `color` isn't one.
 */
export function processColorUI(color: unknown): number | null {
  "worklet";
  const rgba = parseColor(color);
  if (rgba === null) return null;
  return ((rgba << 24) | (rgba >>> 8)) | 0;
}

/**
 * Maps `value` from `inputRange` onto colors, interpolating each RGBA channel. Ranges are
 * increasing and the same length; outside them the end colors hold. Returns an `rgba()` string.
 */
export function interpolateColor(value: number, inputRange: readonly number[], outputRange: readonly string[]): string {
  "worklet";
  if (inputRange.length < 2 || inputRange.length !== outputRange.length) {
    throw new Error("interpolateColor: inputRange and outputRange need the same length, at least 2.");
  }
  let i = 1;
  while (i < inputRange.length - 1 && value > inputRange[i]!) i++;
  const lo = inputRange[i - 1]!;
  const hi = inputRange[i]!;
  const t = hi === lo ? 0 : Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
  const a = parseColor(outputRange[i - 1]) ?? 0;
  const b = parseColor(outputRange[i]) ?? 0;
  const mix = (shift: number) => {
    const from = (a >>> shift) & 0xff;
    const to = (b >>> shift) & 0xff;
    return from + (to - from) * t;
  };
  const alpha = mix(0) / 255;
  return `rgba(${Math.round(mix(24))}, ${Math.round(mix(16))}, ${Math.round(mix(8))}, ${Math.round(alpha * 1000) / 1000})`;
}

/**
 * Maps `value` from `inputRange` onto `outputRange` linearly, piece by piece. Outside the
 * ranges it extends the end pieces, unless `extrapolate` is `"clamp"`.
 */
export function interpolate(
  value: number,
  inputRange: readonly number[],
  outputRange: readonly number[],
  extrapolate: "extend" | "clamp" = "extend",
): number {
  "worklet";
  if (inputRange.length < 2 || inputRange.length !== outputRange.length) {
    throw new Error("interpolate: inputRange and outputRange need the same length, at least 2.");
  }
  let i = 1;
  while (i < inputRange.length - 1 && value > inputRange[i]!) i++;
  const lo = inputRange[i - 1]!;
  const hi = inputRange[i]!;
  let t = hi === lo ? 0 : (value - lo) / (hi - lo);
  if (extrapolate === "clamp") t = Math.max(0, Math.min(1, t));
  return outputRange[i - 1]! + (outputRange[i]! - outputRange[i - 1]!) * t;
}
