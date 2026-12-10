// Stands in for `react-native/Libraries/Utilities/Dimensions` under vitest (vitest.config.ts).
// `setDimensions` sends a change, as native's `didUpdateDimensions` does.
type Metrics = { width: number; height: number; scale: number; fontScale: number };
const initial = () => ({ window: { width: 400, height: 800, scale: 2, fontScale: 1 }, screen: { width: 400, height: 840, scale: 2, fontScale: 1 } });
let dims = initial();
const listeners = new Set<(dims: { window: Metrics; screen: Metrics }) => void>();

/**
 * New metrics, merged into the current ones: `{ window: { width: 800, height: 400 } }` turns the
 * window and keeps its scale, font scale and the screen.
 */
export function setDimensions(next: { window?: Partial<Metrics>; screen?: Partial<Metrics> }): void {
  dims = { window: { ...dims.window, ...next.window }, screen: { ...dims.screen, ...next.screen } };
  for (const listener of listeners) listener(dims);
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
