// Stands in for `react-native/Libraries/Utilities/Dimensions` under vitest (vitest.config.ts).
// `setDimensions` sends a change, as native's `didUpdateDimensions` does.
type Metrics = { width: number; height: number; scale: number; fontScale: number };
let dims = { window: { width: 400, height: 800, scale: 2, fontScale: 1 }, screen: { width: 400, height: 840, scale: 2, fontScale: 1 } };
const listeners = new Set<(dims: { window: Metrics; screen: Metrics }) => void>();

export function setDimensions(next: { window: Metrics; screen: Metrics }): void {
  dims = next;
  for (const listener of listeners) listener(next);
}

export default {
  get: (dim: "window" | "screen"): Metrics => dims[dim],
  addEventListener(_event: "change", handler: (dims: { window: Metrics; screen: Metrics }) => void) {
    listeners.add(handler);
    return { remove: () => listeners.delete(handler) };
  },
};
