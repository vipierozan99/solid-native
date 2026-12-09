export { FakeFabric, FakeNode, type JSONNode, type Layout } from "./fake-fabric";

/** Resolves after every queued microtask (Solid's flush, then our commit) has run. */
export function nextCommit(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The stub vitest resolves RN's SoundManager to; counts `playTouchSound` calls. */
export { default as SoundManager } from "./react-native/SoundManager";
export { default as BackHandler } from "./react-native/BackHandler";
export { default as DeviceEventEmitter } from "./react-native/RCTDeviceEventEmitter";
export { default as StatusBarManager, calls as statusBarCalls, statusBar } from "./react-native/StatusBarManager";
/** Sends a dimensions change, as native's `didUpdateDimensions` does. */
export { setDimensions, default as Dimensions } from "./react-native/Dimensions";
/** Changes the color scheme and tells listeners, as native's `appearanceChanged` does. */
export { setColorScheme } from "./react-native/AppearanceModule";
/** The stub of Android's AccessibilityInfo module: set its `state`, read its `announcements`. */
export { state as accessibilityState, announcements as accessibilityAnnouncements } from "./react-native/AccessibilityInfoModule";
export { alerts, pressAlertButton, dismissAlert, type ShownAlert, type AlertButton } from "./react-native/Alert";
export { openedURLs, openURLFromOutside, linking } from "./react-native/Linking";
export { setAppState } from "./react-native/AppState";
export { vibrations } from "./react-native/Vibration";
export { shared } from "./react-native/Share";
export { toasts } from "./react-native/ToastAndroid";
export { permissions, requested as requestedPermissions } from "./react-native/PermissionsAndroid";
export { setImageSize, prefetched as prefetchedImages } from "./react-native/ImageLoader";

import { resetAlerts } from "./react-native/Alert";
import { resetLinking } from "./react-native/Linking";
import { resetAppState } from "./react-native/AppState";
import { vibrations } from "./react-native/Vibration";
import { shared } from "./react-native/Share";
import { toasts } from "./react-native/ToastAndroid";
import { permissions, requested } from "./react-native/PermissionsAndroid";
import { resetDimensions } from "./react-native/Dimensions";
import { resetColorScheme } from "./react-native/AppearanceModule";
import { resetClipboard } from "./react-native/Clipboard";
import { resetImageLoader } from "./react-native/ImageLoader";
import { resetStatusBarManager } from "./react-native/StatusBarManager";
import { announcements } from "./react-native/AccessibilityInfoModule";

/** Puts every RN API stub back as a fresh app has it: between tests (the testing package's setup). */
export function resetNativeStubs(): void {
  resetAlerts();
  resetLinking();
  resetAppState();
  resetDimensions();
  resetColorScheme();
  resetClipboard();
  resetImageLoader();
  resetStatusBarManager();
  vibrations.length = 0;
  shared.length = 0;
  toasts.length = 0;
  requested.length = 0;
  for (const name of Object.keys(permissions)) delete permissions[name];
  announcements.length = 0;
}
