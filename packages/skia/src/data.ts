import type {
  DataModule,
  DataSourceParam,
  SkAnimatedImage,
  SkData,
  SkFont,
  SkFontMgr,
  SkImage,
  Skia as SkiaApi,
  SkSVG,
  SkTypeface,
  SkTypefaceFontProvider,
} from "@shopify/react-native-skia/lib/module/skia/types";
import { FontSlant, FontWeight } from "@shopify/react-native-skia/lib/module/skia/types";
import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";
import { createEffect, createSignal, type Accessor } from "solid-js";

/**
 * Loading fonts, images, SVGs and other data for Skia: react-native-skia's hooks (`useFont`,
 * `useImage`, …, in its `skia/core`) as Solid accessors. Theirs import React; the loading itself
 * is Skia's (`Skia.Data.fromURI`, and a factory per kind).
 */

const skia = () => (globalThis as unknown as { SkiaApi: SkiaApi }).SkiaApi;

/** Where data comes from: a bundled asset (`require("./font.ttf")`), a URI, bytes, or nothing yet. */
export type Source = DataSourceParam;

/** A source, or an accessor of one: the data loads again when it changes. */
export type SourceInput = Source | Accessor<Source>;

/** Loads `source` and makes something of its bytes with `factory` (null when it can't). */
export function loadData<T>(source: Source, factory: (data: SkData) => T | null, onError?: (error: Error) => void): Promise<T | null> {
  if (source == null) return Promise.resolve(null);
  const made = (data: SkData) => {
    const value = factory(data);
    if (value === null) onError?.(new Error("Could not load data"));
    return value;
  };
  if (source instanceof Uint8Array) return Promise.resolve(made(skia().Data.fromBytes(source)));
  return skia().Data.fromURI(uriOf(source)).then(made);
}

/** A bundled asset's URI (react-native-skia's `Platform.resolveAsset`). */
function uriOf(source: Exclude<Source, null | undefined | Uint8Array>): string {
  if (typeof source === "string") return source;
  const asset = typeof source === "object" && "default" in source ? (source as { default: unknown }).default : source;
  if (typeof asset === "string") return asset;
  if (typeof asset === "number") return resolveAssetSource(asset)?.uri ?? "";
  return (asset as { uri: string }).uri;
}

/** The value made from `source`'s data: null until it's loaded (and when it can't be). */
function createLoaded<T>(source: SourceInput, factory: (data: SkData) => T | null, onError?: (error: Error) => void): Accessor<T | null> {
  // Boxed: a Skia object is a function-free object, but signals compare by identity anyway.
  const [value, setValue] = createSignal<{ value: T | null }>({ value: null });
  createEffect(
    () => (typeof source === "function" ? (source as Accessor<Source>)() : source),
    (next: Source) => {
      let current = true;
      loadData(next, factory, onError).then(
        (loaded) => current && setValue({ value: loaded }),
        (error: Error) => current && onError?.(error),
      );
      return () => {
        current = false;
      };
    },
  );
  return () => value().value;
}

/** An image (react-native-skia's `useImage`). */
export function createImage(source: SourceInput, onError?: (error: Error) => void): Accessor<SkImage | null> {
  return createLoaded(source, (data) => skia().Image.MakeImageFromEncoded(data), onError);
}

/** An animated image, a GIF or WebP (`useAnimatedImage`). */
export function createAnimatedImage(source: SourceInput, onError?: (error: Error) => void): Accessor<SkAnimatedImage | null> {
  return createLoaded(source, (data) => skia().AnimatedImage.MakeAnimatedImageFromEncoded(data), onError);
}

/** A typeface, from a font file (`useTypeface`). */
export function createTypeface(source: SourceInput, onError?: (error: Error) => void): Accessor<SkTypeface | null> {
  return createLoaded(source, (data) => skia().Typeface.MakeFreeTypeFaceFromData(data), onError);
}

/** A font of `size` from a font file (`useFont`). */
export function createFont(source: SourceInput, size = 14, onError?: (error: Error) => void): Accessor<SkFont | null> {
  const typeface = createTypeface(source, onError);
  return () => {
    const face = typeface();
    return face ? skia().Font(face, size) : null;
  };
}

/** An SVG document, for `<ImageSVG>` (`useSVG`). */
export function createSVG(source: SourceInput, onError?: (error: Error) => void): Accessor<SkSVG | null> {
  return createLoaded(source, (data) => skia().SVG.MakeFromData(data), onError);
}

/** The raw data (`useData`). */
export function createData(source: SourceInput, onError?: (error: Error) => void): Accessor<SkData | null> {
  return createLoaded(source, (data) => data, onError);
}

/**
 * A font manager with these font files by family name, for paragraphs (`useFonts`):
 * `createFonts({ Roboto: [require("./Roboto-Regular.ttf"), require("./Roboto-Bold.ttf")] })`.
 */
export function createFonts(sources: Record<string, DataModule[]>): Accessor<SkTypefaceFontProvider | null> {
  const [manager, setManager] = createSignal<{ value: SkTypefaceFontProvider | null }>({ value: null });
  const loads = Object.entries(sources).flatMap(([family, files]) =>
    files.map((file) =>
      skia()
        .Data.fromURI(uriOf(file))
        .then((data) => {
          const typeface = skia().Typeface.MakeFreeTypeFaceFromData(data);
          if (typeface === null) throw new Error(`Couldn't create a typeface for ${family}`);
          return [family, typeface] as const;
        }),
    ),
  );
  void Promise.all(loads).then((typefaces) => {
    const provider = skia().TypefaceFontProvider.Make();
    for (const [family, typeface] of typefaces) provider.registerFont(typeface, family);
    setManager({ value: provider });
  });
  return () => manager().value;
}

/** A font style, as React Native's text style names it (or Skia's enums). */
export interface FontStyle {
  fontFamily: string;
  fontSize: number;
  fontStyle: "normal" | "italic" | "oblique" | FontSlant;
  fontWeight: "normal" | "bold" | "100" | "200" | "300" | "400" | "500" | "600" | "700" | "800" | "900" | FontWeight;
}

/** A system font matching `style` (react-native-skia's `matchFont`): no file needed. */
export function matchFont(style: Partial<FontStyle> = {}, fontMgr: SkFontMgr = skia().FontMgr.System()): SkFont {
  const { fontFamily = "System", fontSize = 14, fontStyle = "normal", fontWeight = "normal" } = style;
  const slant =
    typeof fontStyle === "number" ? fontStyle : fontStyle === "italic" ? FontSlant.Italic : fontStyle === "oblique" ? FontSlant.Oblique : FontSlant.Upright;
  const weight =
    typeof fontWeight === "number"
      ? fontWeight
      : fontWeight === "normal"
        ? FontWeight.Normal
        : fontWeight === "bold"
          ? FontWeight.Bold
          : (parseInt(fontWeight, 10) as FontWeight);
  const typeface = fontMgr.matchFamilyStyle(fontFamily, { weight, width: 5, slant });
  return skia().Font(typeface, fontSize);
}

/** The system's font families (`listFontFamilies`). */
export function listFontFamilies(fontMgr: SkFontMgr = skia().FontMgr.System()): string[] {
  const families = new Set<string>();
  for (let i = 0; i < fontMgr.countFamilies(); i++) families.add(fontMgr.getFamilyName(i));
  return [...families];
}
