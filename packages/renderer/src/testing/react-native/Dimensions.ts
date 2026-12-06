// Stands in for `react-native/Libraries/Utilities/Dimensions` under vitest (vitest.config.ts).
export default {
  get: (_dim: "window" | "screen") => ({ width: 400, height: 800, scale: 2, fontScale: 1 }),
};
