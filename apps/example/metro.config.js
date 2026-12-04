const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const root = path.resolve(__dirname, '../..');
const logBox = path.join('react-native', 'Libraries', 'LogBox', 'LogBox.js');

// TODO: move into a shared @solid-native/metro-config once there's a second app.
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [root],
  resolver: {
    nodeModulesPaths: [path.join(root, 'node_modules')],
    // LogBox.js imports React; RN requires it in dev. See @solid-native/renderer/logbox-stub.
    resolveRequest(context, moduleName, platform) {
      // react-native-worklets only needs TurboModuleRegistry from the package index.
      if (moduleName === 'react-native' && context.originModulePath.includes(`${path.sep}react-native-worklets${path.sep}`)) {
        return { type: 'sourceFile', filePath: path.join(__dirname, 'shims', 'react-native-for-worklets.js') };
      }
      const resolution = context.resolveRequest(context, moduleName, platform);
      if (resolution.type === 'sourceFile' && resolution.filePath.endsWith(logBox)) {
        return { type: 'sourceFile', filePath: require.resolve('@solid-native/renderer/logbox-stub') };
      }
      return resolution;
    },
  },
  serializer: {
    // Replaces RN's InitializeCore, which also loads React's AppRegistry and LogBox.
    getModulesRunBeforeMainModule: () => [require.resolve('@solid-native/renderer/setup')],
  },
});
