// Style types and `StyleSheet`, as RN's (docs/styling.md). The types are RN's own, widened so a
// value can also be a UI value from @vipierozan99/solid-native-animated (a function the UI thread drives).
import type {
  ColorValue,
  ImageStyle as RNImageStyle,
  TextStyle as RNTextStyle,
  ViewStyle as RNViewStyle,
} from "react-native";
import PixelRatio from "react-native/Libraries/Utilities/PixelRatio";
import { setStyleProcessor } from "@vipierozan99/solid-native-renderer";

/**
 * A color from the platform: `PlatformColor("?attr/colorAccent", "@android:color/holo_blue_dark")`
 * on Android (the first that resolves), `PlatformColor("labelColor")` on iOS. RN's own.
 */
export { PlatformColor } from "react-native/Libraries/StyleSheet/PlatformColorValueTypes";
/** A color for light and dark mode, `DynamicColorIOS({ light, dark })`. iOS only (throws elsewhere), as RN's. */
export { DynamicColorIOS } from "react-native/Libraries/StyleSheet/PlatformColorValueTypesIOS";

export type { ColorValue };

/** A value, or a UI value from @vipierozan99/solid-native-animated that gives it (a function the UI thread drives). */
export type UIValued<T> = T | (() => Exclude<T, undefined>);

/** A `transform` array where each entry's values may be UI values. */
export type TransformEntries<T> = T extends readonly (infer E)[]
  ? readonly (E extends object ? { [K in keyof E]: UIValued<E[K]> } : E)[]
  : T;

/**
 * A style where each value may instead be a UI value: `opacity: x` with `x = createUIValue(1)`,
 * a `transform` entry's value (`[{ translateX: x }]`), or the whole `transform`. The renderer
 * warns in dev about a function that isn't a UI value (a JS signal: read it, `opacity()`).
 */
export type WithUIValues<S> = {
  [K in keyof S]: K extends "transform" ? UIValued<S[K]> | TransformEntries<Exclude<S[K], string | undefined>> : UIValued<S[K]>;
};

export type ViewStyle = WithUIValues<RNViewStyle>;
export type TextStyle = WithUIValues<RNTextStyle>;
export type ImageStyle = WithUIValues<RNImageStyle>;

/** What a `style` prop takes: a style, falsy values, and arrays of them, nested. Later entries win. */
export type StyleProp<T> = T | false | null | undefined | readonly StyleProp<T>[];

function mergeInto(out: Record<string, unknown>, style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) for (const entry of style) mergeInto(out, entry);
  else if (style && typeof style === "object") Object.assign(out, style);
  return out;
}

/** The styles in a style prop, arrays opened. */
export type FlatStyle<S> = S extends readonly (infer E)[] ? FlatStyle<E> : Exclude<S, false | null | undefined>;

/** What `StyleSheet.create` takes: styles by name. */
export type NamedStyles<S> = { [K in keyof S]: ViewStyle | TextStyle | ImageStyle };

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

const absoluteFill = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;
if (dev) Object.freeze(absoluteFill);

let hairlineWidth: number | undefined;

/**
 * RN's `StyleSheet`. `create` returns the object it's given (frozen in dev): it's for types and
 * ports, not speed. A component runs once in Solid, so a style written inline isn't rebuilt on
 * each update, and styles can go wherever reads best.
 */
export const StyleSheet = {
  create<const S extends NamedStyles<S>>(styles: S): Readonly<S> {
    if (dev) for (const key in styles) if (styles[key]) Object.freeze(styles[key]);
    return styles;
  },

  /** One object for a style array, later entries winning; the style itself when it isn't an array. */
  flatten<S extends StyleProp<object>>(style: S): FlatStyle<S> | undefined {
    if (style === null || typeof style !== "object") return undefined;
    if (!Array.isArray(style)) return style as FlatStyle<S>;
    return mergeInto({}, style) as FlatStyle<S>;
  },

  /** `[a, b]`, or one of them when the other is falsy (no new array). */
  compose<A extends StyleProp<object>, B extends StyleProp<object>>(a: A, b: B): A | B | readonly [A, B] {
    return a && b ? [a, b] : a || b;
  },

  /** The width of a thin line: a whole number of pixels, close to 0.4 dp. */
  get hairlineWidth(): number {
    if (hairlineWidth === undefined) {
      hairlineWidth = PixelRatio.roundToNearestPixel(0.4);
      if (hairlineWidth === 0) hairlineWidth = 1 / PixelRatio.get();
    }
    return hairlineWidth;
  },

  /**
   * Converts style key `property` with `process` before it goes to native, in place of RN's
   * converter (or the color conversion) for that key. For what's set after this call.
   */
  setStyleAttributePreprocessor(property: string, process: (value: unknown) => unknown): void {
    setStyleProcessor(property, process as (value: never) => unknown);
  },

  absoluteFill,
  /** The same as `absoluteFill`, kept for ports. */
  absoluteFillObject: absoluteFill,
};
