// The React bench bundle (metro.react.config.js sets this) is ordinary React Native code and
// needs the preset's React JSX transform; the Solid app must not get it.
const reactBench = process.env.SOLID_NATIVE_REACT_BENCH === '1';

module.exports = reactBench
  ? { presets: ['module:@react-native/babel-preset'], plugins: ['react-native-worklets/plugin'] }
  : {
      // useTransformReactJSXExperimental: drop the preset's React JSX transforms. Solid's plugin owns
      // JSX, and in dev the preset's jsx-self/jsx-source would add `__self` (the global object) and
      // `__source` to every element; Solid passes them on as props, and native OOMs converting them.
      presets: [['module:@react-native/babel-preset', { useTransformReactJSXExperimental: true }]],
      // Compiles 'worklet' functions so they can run on the UI runtime. @solid-native/animated's
      // plugin goes first: it makes createUIMemo's functions worklets and rejects JS signals read
      // inside worklets (docs/animated.md).
      plugins: ['@solid-native/animated/babel', 'react-native-worklets/plugin'],
      overrides: [
        {
          // Solid JSX in our own code only; RN's sources contain React JSX we never bundle.
          test: (file) => /\.[jt]sx$/.test(file) && !file.includes('node_modules'),
          plugins: [['@solidjs/babel-plugin', { moduleName: '@solid-native/renderer', generate: 'universal' }]],
        },
      ],
    };
