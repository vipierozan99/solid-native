import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { createSignal, onCleanup, getOwner, type Accessor } from "solid-js";
import NativeAccessibilityInfo from "react-native/Libraries/Components/AccessibilityInfo/NativeAccessibilityInfo";
import RCTDeviceEventEmitter from "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter";

/**
 * RN's `AccessibilityInfo`, same API, on Android's AccessibilityInfo module. RN's own imports
 * its React renderer (for `sendAccessibilityEvent`), so it's written again here; this one's
 * `sendAccessibilityEvent` takes a host node (a `ref`). iOS-only queries resolve `false`, as
 * RN's do on Android.
 */

interface NativeModule {
  isReduceMotionEnabled(cb: (value: boolean) => void): void;
  isTouchExplorationEnabled(cb: (value: boolean) => void): void;
  isAccessibilityServiceEnabled?(cb: (value: boolean) => void): void;
  isInvertColorsEnabled?(cb: (value: boolean) => void): void;
  isGrayscaleEnabled?(cb: (value: boolean) => void): void;
  isHighTextContrastEnabled?(cb: (value: boolean) => void): void;
  getRecommendedTimeoutMillis?(ms: number, cb: (value: number) => void): void;
  announceForAccessibility(text: string): void;
}

const nativeModule = () => NativeAccessibilityInfo as NativeModule | null;

/** A query of the native module, `false` when it doesn't have it (older Android, or iOS here). */
function query(method: keyof NativeModule): Promise<boolean> {
  const module = nativeModule();
  const fn = module?.[method] as ((cb: (value: boolean) => void) => void) | undefined;
  if (!fn) return Promise.resolve(false);
  return new Promise((resolve) => fn.call(module, resolve));
}

export type AccessibilityChangeEventName =
  | "change"
  | "screenReaderChanged"
  | "reduceMotionChanged"
  | "highTextContrastChanged"
  | "accessibilityServiceChanged"
  | "invertColorsChanged"
  | "grayscaleChanged"
  | "announcementFinished"
  | "boldTextChanged"
  | "reduceTransparencyChanged"
  | "darkerSystemColorsChanged";

/** Events, by their RN name, as Android's module sends them. */
const EVENTS: Record<AccessibilityChangeEventName, string> = {
  change: "touchExplorationDidChange",
  screenReaderChanged: "touchExplorationDidChange",
  reduceMotionChanged: "reduceMotionDidChange",
  highTextContrastChanged: "highTextContrastDidChange",
  accessibilityServiceChanged: "accessibilityServiceDidChange",
  invertColorsChanged: "invertColorDidChange",
  grayscaleChanged: "grayscaleModeDidChange",
  // iOS only: never sent on Android.
  announcementFinished: "announcementFinished",
  boldTextChanged: "boldTextChanged",
  reduceTransparencyChanged: "reduceTransparencyChanged",
  darkerSystemColorsChanged: "darkerSystemColorsChanged",
};
export type AccessibilityEventType = "click" | "focus" | "viewHoverEnter" | "windowStateChange";

export const AccessibilityInfo = {
  isScreenReaderEnabled: () => query("isTouchExplorationEnabled"),
  isReduceMotionEnabled: () => query("isReduceMotionEnabled"),
  isAccessibilityServiceEnabled: () => query("isAccessibilityServiceEnabled"),
  isInvertColorsEnabled: () => query("isInvertColorsEnabled"),
  isGrayscaleEnabled: () => query("isGrayscaleEnabled"),
  isHighTextContrastEnabled: () => query("isHighTextContrastEnabled"),
  /** iOS only. */
  isBoldTextEnabled: () => Promise.resolve(false),
  /** iOS only. */
  isReduceTransparencyEnabled: () => Promise.resolve(false),
  /** iOS only. */
  isDarkerSystemColorsEnabled: () => Promise.resolve(false),
  /** iOS only. */
  prefersCrossFadeTransitions: () => Promise.resolve(false),

  /** How long to show something the user must read or act on, given `originalTimeout` ms. */
  getRecommendedTimeoutMillis(originalTimeout: number): Promise<number> {
    const module = nativeModule();
    if (!module?.getRecommendedTimeoutMillis) return Promise.resolve(originalTimeout);
    return new Promise((resolve) => module.getRecommendedTimeoutMillis!(originalTimeout, resolve));
  },

  /** Has the screen reader say `announcement`. */
  announceForAccessibility(announcement: string): void {
    nativeModule()?.announceForAccessibility(announcement);
  },

  /** As `announceForAccessibility`; the options are iOS's. */
  announceForAccessibilityWithOptions(announcement: string, _options: { queue?: boolean }): void {
    nativeModule()?.announceForAccessibility(announcement);
  },

  /** Sends an accessibility event from a view: `focus` moves the screen reader's focus to it. */
  sendAccessibilityEvent(node: HostNode, eventType: AccessibilityEventType): void {
    node.sendAccessibilityEvent(eventType);
  },

  /** @deprecated `sendAccessibilityEvent(node, "focus")`. */
  setAccessibilityFocus(node: HostNode): void {
    node.sendAccessibilityEvent("focus");
  },

  addEventListener(event: AccessibilityChangeEventName, handler: (value: boolean) => void): { remove(): void } {
    return RCTDeviceEventEmitter.addListener(EVENTS[event], handler as (...args: unknown[]) => void);
  },
};

/**
 * A setting as a signal: `false` until the query answers, then its value, kept current by its
 * change event. Stops listening with its owner.
 */
function setting(get: () => Promise<boolean>, event: AccessibilityChangeEventName): Accessor<boolean> {
  const [value, setValue] = createSignal(false);
  let live = true;
  const subscription = AccessibilityInfo.addEventListener(event, (v) => setValue(v));
  void get().then((v) => live && setValue(v));
  if (getOwner()) {
    onCleanup(() => {
      live = false;
      subscription.remove();
    });
  }
  return value;
}

/** Whether a screen reader (TalkBack) is on, as a signal. */
export function screenReaderEnabled(): Accessor<boolean> {
  return setting(AccessibilityInfo.isScreenReaderEnabled, "screenReaderChanged");
}

/** Whether the user asked for less motion (Android's "Remove animations"), as a signal. */
export function reduceMotionEnabled(): Accessor<boolean> {
  return setting(AccessibilityInfo.isReduceMotionEnabled, "reduceMotionChanged");
}
