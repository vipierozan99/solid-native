// 'react-native' for libraries in a Solid Native app (docs/dx.md, "Libraries"): the package's
// APIs that don't need React, without its index. Metro bundles everything the index can load,
// React's renderers and components included, and our Babel setup doesn't compile their JSX.
// index.cjs resolves every bare 'react-native' (and 'react-native/unstable-internals-do-not-use')
// imported from outside react-native itself to this file: react-native-worklets, Expo's dev
// runtime and HMR client, and Expo modules (expo-modules-core, expo-file-system, …).
//
// A React API (View, Image as a component, findNodeHandle, requireNativeComponent, …) reads as
// undefined here. CommonJS getters, like RN's index: each module loads on first use. Metro
// still bundles every one, so each must stay React-free (pnpm check:bundle).
module.exports = {
  // Native modules and events.
  get NativeModules() {
    return require('react-native/Libraries/BatchedBridge/NativeModules').default;
  },
  get TurboModuleRegistry() {
    return require('react-native/Libraries/TurboModule/TurboModuleRegistry');
  },
  get NativeEventEmitter() {
    return require('react-native/Libraries/EventEmitter/NativeEventEmitter').default;
  },
  get DeviceEventEmitter() {
    return require('react-native/Libraries/EventEmitter/RCTDeviceEventEmitter').default;
  },
  get NativeAppEventEmitter() {
    return require('react-native/Libraries/EventEmitter/RCTNativeAppEventEmitter').default;
  },

  // Platform and device.
  get Platform() {
    return require('react-native/Libraries/Utilities/Platform').default;
  },
  get PixelRatio() {
    return require('react-native/Libraries/Utilities/PixelRatio').default;
  },
  get Dimensions() {
    return require('react-native/Libraries/Utilities/Dimensions').default;
  },
  get Appearance() {
    return require('react-native/Libraries/Utilities/Appearance');
  },
  get I18nManager() {
    return require('react-native/Libraries/ReactNative/I18nManager').default;
  },
  get AppState() {
    return require('react-native/Libraries/AppState/AppState').default;
  },
  get BackHandler() {
    return require('react-native/Libraries/Utilities/BackHandler').default;
  },
  get Linking() {
    return require('react-native/Libraries/Linking/Linking').default;
  },
  get Alert() {
    return require('react-native/Libraries/Alert/Alert').default;
  },
  get Vibration() {
    return require('react-native/Libraries/Vibration/Vibration').default;
  },
  get Share() {
    return require('react-native/Libraries/Share/Share').default;
  },
  get ToastAndroid() {
    return require('react-native/Libraries/Components/ToastAndroid/ToastAndroid').default;
  },
  get PermissionsAndroid() {
    return require('react-native/Libraries/PermissionsAndroid/PermissionsAndroid').default;
  },
  get Networking() {
    return require('react-native/Libraries/Network/RCTNetworking').default;
  },
  get Systrace() {
    return require('react-native/Libraries/Performance/Systrace');
  },

  // Colors and assets.
  get processColor() {
    return require('react-native/Libraries/StyleSheet/processColor').default;
  },
  get AssetRegistry() {
    // The package's public entry for it: same functions, same registry.
    return require('react-native/asset-registry');
  },
  /** Image's static resolveAssetSource only (expo-asset); Image itself is a React component. */
  get Image() {
    return { resolveAssetSource: require('react-native/Libraries/Image/resolveAssetSource').default };
  },

  // Dev tools.
  get DevSettings() {
    return require('react-native/Libraries/Utilities/DevSettings').default;
  },
  /** The renderer's stub, which feeds the dev overlay. */
  get LogBox() {
    return require('@vipierozan99/solid-native-renderer/logbox-stub').default;
  },

  // react-native/unstable-internals-do-not-use, for Expo's HMR client and dev runtime.
  /**
   * Expo shows "Refreshing..." when Metro starts a build for an edit: compile errors from the
   * last one are stale then (clearCompileErrors in the renderer's dev-errors.ts).
   */
  get DevLoadingView() {
    const view = require('react-native/Libraries/Utilities/DevLoadingView').default;
    return {
      showMessage(message, type, options) {
        if (type === 'refresh') require('@vipierozan99/solid-native-renderer/logbox-stub').default.clearCompileErrors();
        view.showMessage(message, type, options);
      },
      hide: () => view.hide(),
    };
  },
  get NativeExceptionsManager() {
    return require('react-native/Libraries/Core/NativeExceptionsManager').default;
  },
  get NativeSourceCode() {
    return require('react-native/Libraries/NativeModules/specs/NativeSourceCode').default;
  },
  get NativeRedBox() {
    return require('react-native/Libraries/NativeModules/specs/NativeRedBox').default;
  },
};
