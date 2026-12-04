declare module "@react-native/normalize-colors" {
  /** Returns 0xRRGGBBAA, a platform color object, or null. */
  export default function normalizeColor(color: string | number): number | object | null;
}
