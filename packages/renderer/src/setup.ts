/**
 * React-free replacement for RN's `InitializeCore` (`setUpDefaultReactNativeEnvironment` in
 * react-native/src/private/setup). Run it before the entry module: Metro's
 * `serializer.getModulesRunBeforeMainModule`, and import it first in the entry so it's in the
 * bundle (Metro only runs listed modules that are already in the graph).
 *
 * Left out because they load React (checked by bundling each module alone):
 * - setUpDOM and the Intersection/Mutation/Resize observers: pull in ReactFabric.
 * - setUpReactDevTools: React DevTools backend.
 * - LogBox.install(): its UI is a React surface. Dev errors go to the dev overlay instead
 *   (./dev-errors.ts, ./logbox-stub.ts; docs/dx.md).
 * - AppRegistry: renders through React; `registerApp` replaces it.
 */
declare const __DEV__: boolean;

require("react-native/Libraries/Core/setUpGlobals");
// The exported alias of src/private/setup/setUpPerformance: it runs it on import.
require("react-native/Libraries/Core/setUpPerformance");
require("react-native/Libraries/Core/polyfillPromise");
require("react-native/Libraries/Core/setUpTimers");
require("react-native/Libraries/Core/setUpErrorHandling");
require("react-native/Libraries/Core/setUpRegeneratorRuntime");
require("react-native/Libraries/Core/setUpXHR");
require("react-native/Libraries/Core/setUpAlert");
require("react-native/Libraries/Core/setUpNavigator");
require("react-native/Libraries/Core/setUpBatchedBridge");
require("react-native/Libraries/Core/setUpSegmentFetcher");
// Android's Back press goes to JS ("hardwareBackPress"); BackHandler is what hands it back to
// the activity when no handler takes it. Without it, Back is swallowed. React-free.
require("react-native/Libraries/Utilities/BackHandler");
// Modules' top-level code runs outside any owner (./module-scope.ts), with
// @vipierozan99/solid-native-metro-config's module-owner.js.
require("./module-scope").installModuleScope();
if (__DEV__) {
  require("react-native/Libraries/Core/checkNativeVersion");
  // HMR client and dev menu wiring; React-free.
  require("react-native/Libraries/Core/setUpDeveloperTools");
  // Fast refresh: Metro's HMR swaps edited components in place (./refresh.ts).
  require("./refresh").installRefresh();
  // The Elements tab in RN DevTools: the host tree, for @vipierozan99/solid-native-metro-config's inspector handler.
  require("./devtools").installDevtools();
  // End-to-end tests' agent: queries and idle() for the driver (docs/testing.md).
  require("./test-agent").installTestAgent();
  // Our warnings warn again after an edit (docs/diagnostics.md).
  require("./diagnostics").installDiagnostics();
  // The dev overlay's stacks, mapped to source by Metro. React-free.
  require("./dev-errors").setSymbolicator({
    parse: (stack: string) => require("react-native/Libraries/Core/Devtools/parseErrorStack").default(stack),
    symbolicate: (frames: unknown) => require("react-native/Libraries/Core/Devtools/symbolicateStackTrace").default(frames),
  });
}

export {};
