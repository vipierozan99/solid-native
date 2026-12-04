module.exports = {
  // useTransformReactJSXExperimental: drop the preset's React JSX transforms. Solid's plugin owns
  // JSX, and in dev the preset's jsx-self/jsx-source would add `__self` (the global object) and
  // `__source` to every element; Solid passes them on as props, and native OOMs converting them.
  presets: [['module:@react-native/babel-preset', { useTransformReactJSXExperimental: true }]],
  overrides: [
    {
      // Solid JSX in our own code only; RN's sources contain React JSX we never bundle.
      test: (file) => /\.[jt]sx$/.test(file) && !file.includes('node_modules'),
      plugins: [['@solidjs/babel-plugin', { moduleName: '@solid-native/renderer', generate: 'universal' }]],
    },
  ],
};
