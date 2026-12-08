// The style keys RN's view config converts in JS before native (`ReactNativeStyleAttributes.js`,
// with `enableNativeCSSParsing` off, its default): CSS-like strings into the arrays and objects
// Fabric's parsers and Android's view managers read, and the colors inside them. RN's own
// converters, deep-imported: they need no React. docs/styling.md.
import processAspectRatio from "react-native/Libraries/StyleSheet/processAspectRatio";
import processBackgroundImage from "react-native/Libraries/StyleSheet/processBackgroundImage";
import processBackgroundPosition from "react-native/Libraries/StyleSheet/processBackgroundPosition";
import processBackgroundRepeat from "react-native/Libraries/StyleSheet/processBackgroundRepeat";
import processBackgroundSize from "react-native/Libraries/StyleSheet/processBackgroundSize";
import processBoxShadow from "react-native/Libraries/StyleSheet/processBoxShadow";
import processFilter from "react-native/Libraries/StyleSheet/processFilter";
import processFontVariant from "react-native/Libraries/StyleSheet/processFontVariant";
import processFontVariationSettings from "react-native/Libraries/StyleSheet/processFontVariationSettings";
import processTransform from "react-native/Libraries/StyleSheet/processTransform";
import processTransformOrigin from "react-native/Libraries/StyleSheet/processTransformOrigin";
import { devWarn } from "./diagnostics";

export const STYLE_PROCESSORS: Record<string, (value: never) => unknown> = {
  aspectRatio: processAspectRatio,
  backgroundImage: processBackgroundImage,
  backgroundPosition: processBackgroundPosition,
  backgroundRepeat: processBackgroundRepeat,
  backgroundSize: processBackgroundSize,
  boxShadow: processBoxShadow,
  filter: processFilter,
  fontVariant: processFontVariant,
  fontVariationSettings: processFontVariationSettings,
  transform: processTransform,
  transformOrigin: processTransformOrigin,
};


/**
 * Converts style key `key` with `process` from now on, in place of RN's converter or the color
 * conversion: RN's `StyleSheet.setStyleAttributePreprocessor`. Values already sent aren't
 * converted again.
 */
export function setStyleProcessor(key: string, process: (value: never) => unknown): void {
  const previous = STYLE_PROCESSORS[key];
  if (previous && previous !== process) devWarn("SN_STYLE_PROCESSOR_REPLACED", `Overwriting ${key} style attribute preprocessor.`, { key, subject: null });
  STYLE_PROCESSORS[key] = process;
}
