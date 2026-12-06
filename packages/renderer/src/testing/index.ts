export { FakeFabric, FakeNode, type JSONNode, type Layout } from "./fake-fabric";

/** Resolves after every queued microtask (Solid's flush, then our commit) has run. */
export function nextCommit(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The stub vitest resolves RN's SoundManager to; counts `playTouchSound` calls. */
export { default as SoundManager } from "./react-native/SoundManager";
export { default as BackHandler } from "./react-native/BackHandler";
export { default as DeviceEventEmitter } from "./react-native/RCTDeviceEventEmitter";
export { default as StatusBarManager, calls as statusBarCalls } from "./react-native/StatusBarManager";
/** Sends a dimensions change, as native's `didUpdateDimensions` does. */
export { setDimensions } from "./react-native/Dimensions";
/** Changes the color scheme and tells listeners, as native's `appearanceChanged` does. */
export { setColorScheme } from "./react-native/AppearanceModule";
/** The stub of Android's AccessibilityInfo module: set its `state`, read its `announcements`. */
export { state as accessibilityState, announcements as accessibilityAnnouncements } from "./react-native/AccessibilityInfoModule";
