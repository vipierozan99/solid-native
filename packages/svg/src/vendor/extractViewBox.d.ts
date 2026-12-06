// react-native-svg's own source, typed here (tsconfig.json "paths"): its TypeScript isn't
// written for our compiler settings.
export default function extractViewBox(props: { viewBox?: string | readonly (number | string)[]; preserveAspectRatio?: string }): {
  minX: number;
  minY: number;
  vbWidth: number;
  vbHeight: number;
  align: string;
  meetOrSlice: number;
} | null;
