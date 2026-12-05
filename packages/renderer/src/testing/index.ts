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
