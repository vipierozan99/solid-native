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
 * - Solid's JSX compiler, universal mode, targeting @solid-native/renderer, for the app's own
 *   .jsx/.tsx files and @solid-native's, which ship as source (not other node_modules: RN's
 *   sources hold React JSX, never bundled).
 * - With @solid-native/animated installed: its plugin (createUIMemo's functions become
 *   worklets; JS signals read inside worklets are rejected), then react-native-worklets'.
 *
 * @param {unknown} _api
 * @param {{ worklets?: boolean }} [options] `worklets: false` leaves out the worklet plugins.
 */
module.exports = function solidNativePreset(_api, options = {}) {
  const worklets = options.worklets ?? canResolve('@solid-native/animated/babel');
  return {
    presets: [[require.resolve('@react-native/babel-preset'), { useTransformReactJSXExperimental: true }]],
    plugins: worklets ? [require.resolve('@solid-native/animated/babel'), require.resolve('react-native-worklets/plugin')] : [],
    overrides: [
      {
        test: (/** @type {string | undefined} */ file) => !!file && /\.[jt]sx$/.test(file) && (!/[\\/]node_modules[\\/]/.test(file) || /[\\/]node_modules[\\/]@solid-native[\\/]/.test(file)),
        plugins: [[require.resolve('@solidjs/babel-plugin'), { moduleName: '@solid-native/renderer', generate: 'universal' }]],
      },
    ],
  };
};

function canResolve(/** @type {string} */ id) {
  try {
    require.resolve(id);
    return true;
  } catch {
    return false;
  }
}
