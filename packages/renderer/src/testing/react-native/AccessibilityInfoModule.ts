// Stands in for `react-native/Libraries/Components/AccessibilityInfo/NativeAccessibilityInfo` under
// vitest: Android's AccessibilityInfo module. Tests set `state` and read `announcements`; events
// are `DeviceEventEmitter.emit("touchExplorationDidChange", true)`, as native sends them.
export const state = {
  reduceMotion: false,
  touchExploration: false,
  accessibilityService: false,
  invertColors: false,
  grayscale: false,
  highTextContrast: false,
  recommendedTimeout: null as number | null,
};
export const announcements: string[] = [];

export default {
  isReduceMotionEnabled: (cb: (v: boolean) => void) => cb(state.reduceMotion),
  isTouchExplorationEnabled: (cb: (v: boolean) => void) => cb(state.touchExploration),
  isAccessibilityServiceEnabled: (cb: (v: boolean) => void) => cb(state.accessibilityService),
  isInvertColorsEnabled: (cb: (v: boolean) => void) => cb(state.invertColors),
  isGrayscaleEnabled: (cb: (v: boolean) => void) => cb(state.grayscale),
  isHighTextContrastEnabled: (cb: (v: boolean) => void) => cb(state.highTextContrast),
  getRecommendedTimeoutMillis: (ms: number, cb: (v: number) => void) => cb(state.recommendedTimeout ?? ms),
  announceForAccessibility: (text: string) => void announcements.push(text),
  setAccessibilityFocus: () => {},
};
