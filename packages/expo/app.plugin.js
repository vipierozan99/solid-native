// @ts-check
// Expo config plugin for Solid Native (docs/dx.md, "Expo"). app.json:
//
//   { "expo": { "plugins": ["@vipierozan99/solid-native-expo"] } }
//
// `expo prebuild` then generates an android/ that runs Solid Native. In MainApplication:
// - core's package first among the app's packages (`SolidCorePackage.first(...)`): its
//   `AndroidTextInput` takes over from React Native's, as view managers are looked up in
//   package order;
// - the feature flags Solid Native's UI-thread layer needs, which RN 0.88 (Expo SDK 58) leaves off.
// The native modules themselves need nothing here: Expo's autolinking finds them
// (react-native.config.js in each package).
const { withMainApplication } = require('expo/config-plugins');

const IMPORTS = [
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlags',
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android',
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsProvider',
  'dev.solidnative.core.SolidCorePackage',
];
const MARKER = '// @vipierozan99/solid-native-expo:';
// Solid Native's UI-thread layer applies UI-thread values through RN's C++ AnimationBackend, which
// RN 0.88's stable release leaves off (0.89 turns it on). After loadReactNative (which sets the
// release's flags), before the React host starts.
const OVERRIDES = `
    ${MARKER} Solid Native's UI-thread layer applies UI-thread values through RN's C++
    // AnimationBackend, which the stable release leaves off.
    ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ReactNativeFeatureFlagsProvider by ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android() {
        override fun useSharedAnimatedBackend(): Boolean = true
        override fun cxxNativeAnimatedEnabled(): Boolean = true
      },
    )`;
const LOAD = /\n[ \t]*loadReactNative\(this\)\n/;
// The app's packages, as Expo's template lists them (`PackageList(this).packages.apply { ... }`).
const PACKAGES = /PackageList\(this\)\.packages\b/;

/** @type {import('expo/config-plugins').ConfigPlugin} */
function withSolidNativeExpo(config) {
  return withMainApplication(config, (config) => {
    const { language } = config.modResults;
    let src = config.modResults.contents;
    if (src.includes(MARKER)) return config;
    if (language !== 'kt') throw new Error(`@vipierozan99/solid-native-expo: MainApplication must be Kotlin, not ${language}`);
    if (!LOAD.test(src)) throw new Error('@vipierozan99/solid-native-expo: no loadReactNative(this) in MainApplication.kt');
    if (!PACKAGES.test(src)) throw new Error('@vipierozan99/solid-native-expo: no PackageList(this).packages in MainApplication.kt');
    for (const name of IMPORTS) {
      if (!src.includes(`import ${name}\n`)) src = src.replace(/^(package [^\n]+\n)/, `$1\nimport ${name}`);
    }
    src = src.replace(LOAD, (line) => `${line.slice(0, -1)}${OVERRIDES}\n`);
    src = src.replace(PACKAGES, (packages) => `SolidCorePackage.first(${packages})`);
    config.modResults.contents = src;
    return config;
  });
}

module.exports = withSolidNativeExpo;
