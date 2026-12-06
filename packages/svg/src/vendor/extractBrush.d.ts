// react-native-svg's own source, typed here (tsconfig.json "paths"): its TypeScript isn't
// written for our compiler settings.
/** A color, `"none"`, `"currentColor"` or `"url(#id)"` as native's brush struct. */
export default function extractBrush(color: string | number): { type: number; payload?: unknown; brushRef?: string } | null;
