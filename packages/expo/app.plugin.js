// @ts-check
// Expo config plugin for Solid Native (docs/dx.md, "Expo"). app.json:
//
//   { "expo": { "plugins": ["@vipierozan99/solid-native-expo"] } }
//
// `expo prebuild` then generates an android/ that runs Solid Native: it adds the feature flags
// @vipierozan99/solid-native-animated needs to MainApplication. The native modules themselves need nothing
// here: Expo's autolinking finds them (react-native.config.js in each package).
const { withMainApplication } = require('expo/config-plugins');

const IMPORTS = [
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlags',
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android',
  'com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsProvider',
];
const MARKER = '// @vipierozan99/solid-native-expo:';
// As templates/app's MainApplication: @vipierozan99/solid-native-animated applies UI-thread values through
// RN's C++ AnimationBackend, which the stable release leaves off. After loadReactNative (which
// sets the release's flags), before the React host starts.
const OVERRIDES = `
    ${MARKER} @vipierozan99/solid-native-animated applies UI-thread values through RN's C++
    // AnimationBackend, which the stable release leaves off.
    ReactNativeFeatureFlags.dangerouslyForceOverride(
      object : ReactNativeFeatureFlagsProvider by ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android() {
        override fun useSharedAnimatedBackend(): Boolean = true
        override fun cxxNativeAnimatedEnabled(): Boolean = true
      },
    )`;
const LOAD = /\n[ \t]*loadReactNative\(this\)\n/;

/** @type {import('expo/config-plugins').ConfigPlugin} */
function withSolidNativeExpo(config) {
  return withMainApplication(config, (config) => {
    const { language } = config.modResults;
    let src = config.modResults.contents;
    if (src.includes(MARKER)) return config;
    if (language !== 'kt') throw new Error(`@vipierozan99/solid-native-expo: MainApplication must be Kotlin, not ${language}`);
    if (!LOAD.test(src)) throw new Error('@vipierozan99/solid-native-expo: no loadReactNative(this) in MainApplication.kt');
    for (const name of IMPORTS) {
      if (!src.includes(`import ${name}\n`)) src = src.replace(/^(package [^\n]+\n)/, `$1\nimport ${name}`);
    }
    src = src.replace(LOAD, (line) => `${line.slice(0, -1)}${OVERRIDES}\n`);
    config.modResults.contents = src;
    return config;
  });
}

module.exports = withSolidNativeExpo;
