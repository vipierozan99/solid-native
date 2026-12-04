// Metro config for the React bench bundle (react-bench/index.js, built with -PreactBench).
// Unlike metro.config.js it keeps RN's own startup (InitializeCore, React's AppRegistry).
const path = require('path');

// Read by babel.config.js (in Metro's workers, which inherit it): React JSX for this bundle.
process.env.SOLID_NATIVE_REACT_BENCH = '1';
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const root = path.resolve(__dirname, '../..');

module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [root],
  // The Babel config differs from the Solid app's, so keep its transforms in a separate cache.
  cacheVersion: 'react-bench',
  resolver: { nodeModulesPaths: [path.join(root, 'node_modules')] },
});
