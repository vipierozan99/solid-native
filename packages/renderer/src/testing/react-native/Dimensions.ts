// Stands in for `react-native/Libraries/Utilities/Dimensions` under vitest (vitest.config.ts).
// `setDimensions` sends a change, as native's `didUpdateDimensions` does.
type Metrics = { width: number; height: number; scale: number; fontScale: number };
const initial = () => ({ window: { width: 400, height: 800, scale: 2, fontScale: 1 }, screen: { width: 400, height: 840, scale: 2, fontScale: 1 } });
let dims = initial();
const listeners = new Set<(dims: { window: Metrics; screen: Metrics }) => void>();

export function setDimensions(next: { window: Metrics; screen: Metrics }): void {
  dims = next;
  for (const listener of listeners) listener(next);
}

/** Back to 400 × 800 at scale 2, between tests: a change event if that's a change. */
export function resetDimensions(): void {
  if (JSON.stringify(dims) !== JSON.stringify(initial())) setDimensions(initial());
}

export default {
  get: (dim: "window" | "screen"): Metrics => dims[dim],
  addEventListener(_event: "change", handler: (dims: { window: Metrics; screen: Metrics }) => void) {
    listeners.add(handler);
    return { remove: () => listeners.delete(handler) };
  },
};
