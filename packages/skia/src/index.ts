/// <reference path="./react-native.d.ts" />
/**
 * Skia for Solid Native (docs/skia.md): a Canvas and Solid components over
 * @shopify/react-native-skia's native drawing, in place of its React ones. The app needs
 * @shopify/react-native-skia 2.14 installed (for its native code); this package uses its
 * JSI API and its recorder, nothing of its React code.
 */
import "./native";
import type { Skia as SkiaApi } from "@shopify/react-native-skia/lib/module/skia/types";

export { Canvas, type CanvasProps, type CanvasRef } from "./canvas";
export * from "./elements";
export {
  createAnimatedImage,
  createData,
  createFont,
  createFonts,
  createImage,
  createSVG,
  createTypeface,
  listFontFamilies,
  loadData,
  matchFont,
  type FontStyle,
  type Source,
  type SourceInput,
} from "./data";

/** Skia's API (`Skia.Path.Make()`, `Skia.Paint()`, `Skia.Color("red")`, …): react-native-skia's `Skia`. */
export const Skia: SkiaApi = (globalThis as unknown as { SkiaApi: SkiaApi }).SkiaApi;

// React-free helpers and types from react-native-skia, as it exports them.
export * from "@shopify/react-native-skia/lib/module/skia/types";
export { vec, point, neg, add, sub, dist } from "@shopify/react-native-skia/lib/module/skia/core/Vector";
export { rect, bounds, topLeft, topRight, bottomLeft, bottomRight, center } from "@shopify/react-native-skia/lib/module/skia/core/Rect";
export { rrect } from "@shopify/react-native-skia/lib/module/skia/core/RRect";
export { processTransform2d } from "@shopify/react-native-skia/lib/module/skia/core/Matrix";
export { createPicture } from "@shopify/react-native-skia/lib/module/skia/core/Picture";
/** Worklets for UI memos: a path between two (same verbs) as a value moves, and a point between two. */
export { interpolatePaths } from "@shopify/react-native-skia/lib/module/animation/functions/interpolatePaths";
export { interpolateVector } from "@shopify/react-native-skia/lib/module/animation/functions/interpolateVector";
