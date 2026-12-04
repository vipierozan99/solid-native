module.exports = {
  presets: ['module:@react-native/babel-preset'],
  overrides: [
    {
      // Solid JSX in our own code only; RN's sources contain React JSX we never bundle.
      test: (file) => /\.[jt]sx$/.test(file) && !file.includes('node_modules'),
      plugins: [['@solidjs/babel-plugin', { moduleName: '@solid-native/renderer', generate: 'universal' }]],
    },
  ],
};
