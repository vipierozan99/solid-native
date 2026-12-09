import Platform from "react-native/Libraries/Utilities/Platform";
import RCTDeviceEventEmitter from "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter";
import KeyboardObserver from "react-native/Libraries/Components/Keyboard/NativeKeyboardObserver";
import { addTestProbe } from "@vipierozan99/solid-native-renderer";
import { blurFocusedInput } from "./text-input";

/** Where the keyboard is, in window coordinates. */
export interface KeyboardMetrics {
  screenX: number;
  screenY: number;
  width: number;
  height: number;
}

export interface KeyboardEvent {
  endCoordinates: KeyboardMetrics;
  /** iOS: the animation's, in ms. */
  duration?: number;
  easing?: string;
}

/** Android sends the `Did` ones only; iOS sends all of them. */
export type KeyboardEventName = "keyboardWillShow" | "keyboardDidShow" | "keyboardWillHide" | "keyboardDidHide" | "keyboardWillChangeFrame" | "keyboardDidChangeFrame";

let metrics: KeyboardMetrics | undefined;
let observing = false;

/**
 * RN's `Keyboard`, without the React renderer RN's module brings in (through `dismissKeyboard`):
 * native's keyboard events arrive on the device event emitter. On iOS, `KeyboardObserver` sends
 * them only once something listens.
 */
export const Keyboard = {
  addListener(event: KeyboardEventName, listener: (event: KeyboardEvent) => void): { remove(): void } {
    observe();
    if (Platform.OS === "ios") KeyboardObserver?.addListener(event);
    const subscription = RCTDeviceEventEmitter.addListener(event, listener);
    return {
      remove() {
        subscription.remove();
        if (Platform.OS === "ios") KeyboardObserver?.removeListeners(1);
      },
    };
  },
  /** Hides the keyboard, by blurring the focused text input. */
  dismiss(): void {
    blurFocusedInput();
  },
  isVisible(): boolean {
    return metrics != null;
  },
  /** Where the keyboard is while it's up. */
  metrics(): KeyboardMetrics | undefined {
    return metrics;
  },
};

/**
 * Tracks the keyboard from now on, as RN's does from its module's load. Core's index calls it:
 * Metro's inline requires load this module only where it's first used, which can be after the
 * keyboard came up (`isVisible` would say it's down).
 */
export function trackKeyboard(): void {
  observe();
}

function observe(): void {
  if (observing) return;
  observing = true;
  // For e2e tests: what the keyboard covers, so a tap doesn't land on a key.
  addTestProbe("keyboard", () => metrics ?? null);
  for (const event of ["keyboardDidShow", "keyboardDidChangeFrame"] as const) {
    if (Platform.OS === "ios") KeyboardObserver?.addListener(event);
    RCTDeviceEventEmitter.addListener(event, (e: KeyboardEvent) => (metrics = e.endCoordinates));
  }
  if (Platform.OS === "ios") KeyboardObserver?.addListener("keyboardDidHide");
  RCTDeviceEventEmitter.addListener("keyboardDidHide", () => (metrics = undefined));
}
