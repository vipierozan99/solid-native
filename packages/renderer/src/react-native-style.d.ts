// RN publishes no types for deep imports (`"types": null` in its exports map). The renderer
// deep-imports RN's style converters (style.ts) so Metro bundles only them, not RN's index.
declare module "react-native/Libraries/StyleSheet/processColor" {
  export default function processColor(color: unknown): number | object | null | undefined;
}
declare module "react-native/Libraries/StyleSheet/processAspectRatio" {
  export default function processAspectRatio(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processBackgroundImage" {
  export default function processBackgroundImage(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processBackgroundPosition" {
  export default function processBackgroundPosition(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processBackgroundRepeat" {
  export default function processBackgroundRepeat(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processBackgroundSize" {
  export default function processBackgroundSize(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processBoxShadow" {
  export default function processBoxShadow(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processFilter" {
  export default function processFilter(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processFontVariant" {
  export default function processFontVariant(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processFontVariationSettings" {
  export default function processFontVariationSettings(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processTransform" {
  export default function processTransform(value: unknown): unknown;
}
declare module "react-native/Libraries/StyleSheet/processTransformOrigin" {
  export default function processTransformOrigin(value: unknown): unknown;
}
