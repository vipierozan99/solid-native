// Stands in for `react-native/Libraries/Image/resolveAssetSource` under vitest
// (vitest.config.ts): an asset id becomes `asset:<id>`, 16 × 16; a `{ uri }` passes through.
export default function resolveAssetSource(source: unknown): { uri: string; width?: number; height?: number; scale?: number } | null {
  if (typeof source === "number") return { uri: `asset:${source}`, width: 16, height: 16, scale: 1 };
  if (source && typeof source === "object") return source as { uri: string };
  return null;
}
