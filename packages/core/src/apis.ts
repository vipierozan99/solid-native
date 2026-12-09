// RN's imperative APIs, from core, with RN's types (docs/styling.md, "Imperative APIs"). They need no
// React: the same modules the React-free `react-native` shim gives libraries
// (packages/metro-config/react-native-without-react.js). Each loads on first use, as RN's index
// does: a module that reads a native module at load shouldn't run before it's needed, and the
// Node tests never load them.
import type * as RN from "react-native";

declare const require: (id: string) => { default?: unknown } & Record<string, unknown>;

/** An object that loads `load()`'s module the first time one of its members is read. */
function lazy<T extends object>(load: () => unknown): T {
  let module: T | undefined;
  const target = () => (module ??= load() as T);
  return new Proxy({} as T, {
    get: (_, key) => {
      const value = Reflect.get(target(), key);
      return typeof value === "function" ? value.bind(target()) : value;
    },
    // Writes reach the module: `vi.spyOn(Alert, "alert")` in a test replaces the module's method.
    set: (_, key, value) => Reflect.set(target(), key, value),
    defineProperty: (_, key, descriptor) => Reflect.defineProperty(target(), key, descriptor),
    deleteProperty: (_, key) => Reflect.deleteProperty(target(), key),
    has: (_, key) => key in target(),
    ownKeys: () => Reflect.ownKeys(target()),
    getOwnPropertyDescriptor: (_, key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(target(), key);
      return descriptor && { ...descriptor, configurable: true };
    },
  });
}

export const Platform = lazy<typeof RN.Platform>(() => require("react-native/Libraries/Utilities/Platform").default);
export const PixelRatio = lazy<typeof RN.PixelRatio>(() => require("react-native/Libraries/Utilities/PixelRatio").default);
/** The window's and screen's size. `windowDimensions()` is the same, as a signal. */
export const Dimensions = lazy<typeof RN.Dimensions>(() => require("react-native/Libraries/Utilities/Dimensions").default);
/** The color scheme, and `setColorScheme` to override it. `colorScheme()` is the same, as a signal. */
export const Appearance = lazy<typeof RN.Appearance>(() => require("react-native/Libraries/Utilities/Appearance"));
export const I18nManager = lazy<typeof RN.I18nManager>(() => require("react-native/Libraries/ReactNative/I18nManager").default);
export const AppState = lazy<typeof RN.AppState>(() => require("react-native/Libraries/AppState/AppState").default);
export const BackHandler = lazy<typeof RN.BackHandler>(() => require("react-native/Libraries/Utilities/BackHandler").default);
export const Linking = lazy<typeof RN.Linking>(() => require("react-native/Libraries/Linking/Linking").default);
export const Alert = lazy<typeof RN.Alert>(() => require("react-native/Libraries/Alert/Alert").default);
export const Vibration = lazy<typeof RN.Vibration>(() => require("react-native/Libraries/Vibration/Vibration").default);
export const Share = lazy<typeof RN.Share>(() => require("react-native/Libraries/Share/Share").default);
/** Android only. */
export const ToastAndroid = lazy<typeof RN.ToastAndroid>(() => require("react-native/Libraries/Components/ToastAndroid/ToastAndroid").default);
/** Android only. */
export const PermissionsAndroid = lazy<typeof RN.PermissionsAndroid>(() => require("react-native/Libraries/PermissionsAndroid/PermissionsAndroid").default);
