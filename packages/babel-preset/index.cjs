// @ts-check

/**
 * Babel preset for a Solid Native app (docs/dx.md). babel.config.js:
 *
 *   module.exports = { presets: ['@solid-native/babel-preset'] };
 *
 * - RN's preset, without its React JSX transforms (`useTransformReactJSXExperimental`): Solid's
 *   plugin owns JSX. In dev the preset's jsx-self/jsx-source would add `__self` (the global
 *   object) and `__source` to every element; Solid passes them on as props, and native OOMs
 *   converting them.
 * - `static-styles.cjs`: `style={styles.box}` with `styles` from `StyleSheet.create` is marked
 *   static, so Solid's compiler doesn't make an effect for it (docs/styling.md).
 * - Solid's JSX compiler, universal mode, targeting @solid-native/renderer, for the app's own
 *   .jsx/.tsx files and @solid-native's, which ship as source (not other node_modules: RN's
 *   sources hold React JSX, never bundled).
 * - `process.env.EXPO_OS` inlined as the platform, for Expo's modules (babel-preset-expo does it
 *   in Expo apps).
 * - With @solid-native/animated installed: its plugin (createUIMemo's functions become
 *   worklets; JS signals read inside worklets are rejected), then react-native-worklets'.
 *
 * @param {{ caller<T>(fn: (caller: unknown) => T): T }} api
 * @param {{ worklets?: boolean }} [options] `worklets: false` leaves out the worklet plugins.
 */
module.exports = function solidNativePreset(api, options = {}) {
  const worklets = options.worklets ?? canResolve('@solid-native/animated/babel');
  // The platform Metro is bundling for (and a cache key for this config).
  const platform = api.caller((caller) => /** @type {{ platform?: string } | undefined} */ (caller)?.platform);
  return {
    presets: [[require.resolve('@react-native/babel-preset'), { useTransformReactJSXExperimental: true }]],
    plugins: [
      ...(platform ? [[inlineExpoOs, { platform }]] : []),
      ...(worklets ? [require.resolve('@solid-native/animated/babel'), require.resolve('react-native-worklets/plugin')] : []),
    ],
    overrides: [
      {
        test: (/** @type {string | undefined} */ file) => !!file && /\.[jt]sx$/.test(file) && (!/[\\/]node_modules[\\/]/.test(file) || /[\\/]node_modules[\\/]@solid-native[\\/]/.test(file)),
        plugins: [require.resolve('./static-styles.cjs'), [require.resolve('@solidjs/babel-plugin'), { moduleName: '@solid-native/renderer', generate: 'universal' }]],
      },
    ],
  };
};

/**
 * `process.env.EXPO_OS` → the platform, as babel-preset-expo does: Expo's modules read it to
 * pick their platform code.
 * @param {{ types: typeof import('@babel/types') }} babel
 * @param {{ platform: string }} options
 */
function inlineExpoOs({ types: t }, { platform }) {
  return {
    name: 'solid-native-inline-expo-os',
    visitor: {
      /** @param {import('@babel/traverse').NodePath<import('@babel/types').MemberExpression>} path */
      MemberExpression(path) {
        if (!path.matchesPattern('process.env.EXPO_OS')) return;
        if (path.parentPath.isAssignmentExpression({ left: path.node })) return;
        path.replaceWith(t.stringLiteral(platform));
      },
    },
  };
}

function canResolve(/** @type {string} */ id) {
  try {
    require.resolve(id);
    return true;
  } catch {
    return false;
  }
}
