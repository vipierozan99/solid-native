// react-native-svg's compiled helpers (lib/module), which have no types of their own next to
// them. We import the compiled JS rather than its TypeScript source, which isn't written for
// strict compiler settings and would be type-checked in every app. index.ts references this file.

declare module "react-native-svg/lib/module/lib/extract/extractBrush" {
  /** A color, `"none"`, `"currentColor"` or `"url(#id)"` as native's brush struct. */
  export default function extractBrush(color: string | number): { type: number; payload?: unknown; brushRef?: string } | null;
}

declare module "react-native-svg/lib/module/lib/extract/extractFill" {
  export default function extractFill(out: Record<string, unknown>, props: Record<string, unknown>, inherited: string[]): void;
}

declare module "react-native-svg/lib/module/lib/extract/extractLengthList" {
  export default function extractLengthList(list?: readonly (number | string)[] | number | string): readonly (number | string)[];
}

declare module "react-native-svg/lib/module/lib/extract/extractOpacity" {
  export default function extractOpacity(opacity: number | string | undefined): number;
}

declare module "react-native-svg/lib/module/lib/extract/extractPolyPoints" {
  export default function extractPolyPoints(points: string | readonly (number | string)[]): string;
}

declare module "react-native-svg/lib/module/lib/extract/extractStroke" {
  export default function extractStroke(out: Record<string, unknown>, props: Record<string, unknown>, inherited: string[]): void;
}

declare module "react-native-svg/lib/module/lib/extract/extractTransform" {
  /** The node's transform props (`transform`, `x`, `y`, `scale`, `rotation`, `origin`, …) as a 2D matrix. */
  export default function extractTransform(props: unknown): number[] | null;
}

declare module "react-native-svg/lib/module/lib/extract/extractViewBox" {
  export default function extractViewBox(props: { viewBox?: string | readonly (number | string)[]; preserveAspectRatio?: string }): {
    minX: number;
    minY: number;
    vbWidth: number;
    vbHeight: number;
    align: string;
    meetOrSlice: number;
  } | null;
}
