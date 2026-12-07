/// <reference path="./react-native-svg.d.ts" />
/**
 * SVG for Solid Native (docs/svg.md): react-native-svg's native views, with Solid components in
 * place of its React ones. The app needs react-native-svg 15.16 installed (for its native code);
 * this package uses its prop extraction, nothing of its React code.
 */
export {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  ForeignObject,
  G,
  Image,
  Line,
  LinearGradient,
  Marker,
  Mask,
  Path,
  Pattern,
  Polygon,
  Polyline,
  RadialGradient,
  Rect,
  Stop,
  Svg,
  Svg as default,
  Symbol,
  Text,
  TextPath,
  TSpan,
  Use,
} from "./elements";
export {
  FeBlend,
  FeColorMatrix,
  FeComposite,
  FeDropShadow,
  FeFlood,
  FeGaussianBlur,
  FeMerge,
  FeMergeNode,
  FeOffset,
  Filter,
} from "./filters";
export { parse, SvgAst, SvgUri, SvgXml, type SvgAstNode, type SvgAstProps, type SvgUriProps, type SvgXmlProps } from "./xml";
export type * from "./types";
