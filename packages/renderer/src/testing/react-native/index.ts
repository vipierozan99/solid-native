// Bare 'react-native' in tests: what the app's React-free shim (metro-config's
// react-native-without-react.js) gives app code and libraries, on the same fakes core's APIs use
// in tests (`native` in @vipierozan99/solid-native-testing drives them). A React API (`View`,
// `findNodeHandle`) is undefined, as in the app.
import DeviceEventEmitter from "./RCTDeviceEventEmitter";

export { default as processColor } from "react-native/Libraries/StyleSheet/processColor";
export { default as Platform } from "./Platform";
export { default as PixelRatio } from "./PixelRatio";
export { default as Dimensions } from "./Dimensions";
export * as Appearance from "./AppearanceModule";
export { default as I18nManager } from "./I18nManager";
export { default as AppState } from "./AppState";
export { default as BackHandler } from "./BackHandler";
export { default as Linking } from "./Linking";
export { default as Alert } from "./Alert";
export { default as Vibration } from "./Vibration";
export { default as Share } from "./Share";
export { default as ToastAndroid } from "./ToastAndroid";
export { default as PermissionsAndroid } from "./PermissionsAndroid";
export { DeviceEventEmitter, DeviceEventEmitter as NativeAppEventEmitter };

/** No native modules in tests: a library's lookup finds none (mock one with `vi.mock`). */
export const NativeModules: Record<string, unknown> = {};

export const TurboModuleRegistry = {
  get: (_name: string): null => null,
  getEnforcing(name: string): never {
    throw new Error(`TurboModuleRegistry.getEnforcing('${name}'): there are no native modules in tests; mock the module that loads it with vi.mock.`);
  },
};

/** RN's: a native module's events, which in tests come from `DeviceEventEmitter.emit`. */
export class NativeEventEmitter {
  constructor(_module?: unknown) {}
  addListener(event: string, listener: (...args: unknown[]) => void): { remove(): void } {
    return DeviceEventEmitter.addListener(event, listener);
  }
  emit(event: string, ...args: unknown[]): void {
    DeviceEventEmitter.emit(event, ...args);
  }
  removeAllListeners(_event?: string): void {}
  listenerCount(_event: string): number {
    return 0;
  }
}
