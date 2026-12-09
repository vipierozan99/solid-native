// Stands in for `react-native/Libraries/Utilities/Platform` under vitest (vitest.config.ts): Android.
const Platform = {
  OS: "android" as const,
  Version: 36,
  isTV: false,
  isTesting: true,
  constants: { Version: 36, Release: "16", Model: "Test", Brand: "test", Manufacturer: "test", isTesting: true, reactNativeVersion: { major: 0, minor: 88, patch: 1 } },
  select<T>(specifics: { android?: T; native?: T; default?: T }): T | undefined {
    return "android" in specifics ? specifics.android : "native" in specifics ? specifics.native : specifics.default;
  },
};
export default Platform;
