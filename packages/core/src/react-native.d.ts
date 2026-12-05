// RN publishes no types for deep imports (`"types": null` in its exports map). We deep-import
// so Metro bundles only these modules: the `react-native` index would pull in React.
declare module "react-native/Libraries/Utilities/Platform" {
  const Platform: { OS: "android" | "ios" | (string & {}) };
  export default Platform;
}

declare module "react-native/Libraries/Components/Sound/SoundManager" {
  const SoundManager: { playTouchSound(): void };
  export default SoundManager;
}

declare module "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter" {
  const RCTDeviceEventEmitter: {
    addListener(event: string, listener: (...args: any[]) => void): { remove(): void };
    emit(event: string, ...args: unknown[]): void;
  };
  export default RCTDeviceEventEmitter;
}
