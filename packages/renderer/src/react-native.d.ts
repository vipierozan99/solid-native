// RN publishes no types for deep imports (`"types": null` in its exports map). Our packages deep-import
// so Metro bundles only these modules: the `react-native` index would pull in React. The renderer's
// index references this file, so these types come along wherever any package is imported.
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

declare module "react-native/Libraries/Image/resolveAssetSource" {
  export default function resolveAssetSource(source: number | { uri: string }): { uri: string; width?: number; height?: number; scale?: number; headers?: Record<string, string> } | null;
}

declare module "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid" {
  const StatusBarManager: { getConstants(): { HEIGHT: number }; setStyle(style?: string | null): void; setHidden(hidden: boolean): void };
  export default StatusBarManager;
}

declare module "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS" {
  const StatusBarManager: { getConstants(): { HEIGHT: number }; setStyle(style: string | null | undefined, animated: boolean): void; setHidden(hidden: boolean, animation: string): void };
  export default StatusBarManager;
}

declare module "react-native/Libraries/Components/Keyboard/NativeKeyboardObserver" {
  const KeyboardObserver: { addListener(event: string): void; removeListeners(count: number): void } | null;
  export default KeyboardObserver;
}

declare module "react-native/Libraries/Utilities/NativeAppearance" {
  const NativeAppearance: { getColorScheme(): "light" | "dark" | null } | null;
  export default NativeAppearance;
}

declare module "react-native/Libraries/Utilities/Dimensions" {
  type Metrics = { width: number; height: number; scale: number; fontScale: number };
  const Dimensions: {
    get(dim: "window" | "screen"): Metrics;
    addEventListener(event: "change", handler: (dims: { window: Metrics; screen: Metrics }) => void): { remove(): void };
  };
  export default Dimensions;
}

declare module "react-native/Libraries/Utilities/PixelRatio" {
  const PixelRatio: { get(): number; getFontScale(): number; roundToNearestPixel(size: number): number; getPixelSizeForLayoutSize(size: number): number };
  export default PixelRatio;
}

declare module "react-native/Libraries/StyleSheet/PlatformColorValueTypes" {
  import type { ColorValue } from "react-native";
  export function PlatformColor(...names: string[]): ColorValue;
}

declare module "react-native/Libraries/StyleSheet/PlatformColorValueTypesIOS" {
  import type { ColorValue } from "react-native";
  export function DynamicColorIOS(tuple: { light: ColorValue; dark: ColorValue; highContrastLight?: ColorValue; highContrastDark?: ColorValue }): ColorValue;
}

declare module "react-native/Libraries/Utilities/Appearance" {
  export function getColorScheme(): "light" | "dark" | null | undefined;
  export function setColorScheme(scheme: "light" | "dark" | "auto" | "unspecified"): void;
  export function addChangeListener(listener: (preferences: { colorScheme: "light" | "dark" | null | undefined }) => void): { remove(): void };
}

declare module "react-native/Libraries/Utilities/BackHandler" {
  const BackHandler: {
    /** Return true to keep the press; false hands it to the next handler, then the activity. */
    addEventListener(event: "hardwareBackPress", handler: () => boolean): { remove(): void };
  };
  export default BackHandler;
}

declare module "react-native/Libraries/Components/AccessibilityInfo/NativeAccessibilityInfo" {
  /** Android's AccessibilityInfo module (null on iOS); its methods are typed where they're used. */
  const NativeAccessibilityInfo: object | null;
  export default NativeAccessibilityInfo;
}

declare module "react-native/Libraries/Components/Clipboard/Clipboard" {
  const Clipboard: { getString(): Promise<string>; setString(content: string): void };
  export default Clipboard;
}
