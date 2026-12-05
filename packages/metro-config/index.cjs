// @ts-check
const path = require('path');

/**
 * Metro config for a Solid Native app (docs/dx.md):
 *
 *   const { getDefaultConfig } = require('@react-native/metro-config');
 *   const { withSolidNative } = require('@solid-native/metro-config');
 *   module.exports = withSolidNative(getDefaultConfig(__dirname));
 *
 * - Runs `@solid-native/renderer/setup` before the app's entry, instead of RN's InitializeCore,
 *   which loads React.
 * - Resolves RN's LogBox to the renderer's stub: LogBox imports React, and RN requires it in
 *   dev. The stub feeds the dev error overlay.
 * - Gives react-native-worklets a 'react-native' with only TurboModuleRegistry, the one thing
 *   it imports from it: the package index would pull React's renderers into the bundle.
 *
 * In a monorepo, pass `root` (the workspace root) to watch it and resolve from its
 * node_modules.
 *
 * @param {import('metro-config').InputConfigT} config
 * @param {{ root?: string }} [options]
 */
function withSolidNative(config, options = {}) {
  const logBox = path.join('react-native', 'Libraries', 'LogBox', 'LogBox.js');
  const worklets = `${path.sep}react-native-worklets${path.sep}`;
  const logBoxStub = require.resolve('@solid-native/renderer/logbox-stub');
  const workletsShim = path.join(__dirname, 'react-native-for-worklets.js');
  const resolver = config.resolver ?? {};
  const previousResolve = resolver.resolveRequest;
  const serializer = config.serializer ?? {};

  return {
    ...config,
    ...(options.root ? { watchFolders: [...(config.watchFolders ?? []), options.root] } : {}),
    resolver: {
      ...resolver,
      ...(options.root
        ? { nodeModulesPaths: [...(resolver.nodeModulesPaths ?? []), path.join(options.root, 'node_modules')] }
        : {}),
      resolveRequest(context, moduleName, platform) {
        if (moduleName === 'react-native' && context.originModulePath.includes(worklets)) {
          return { type: 'sourceFile', filePath: workletsShim };
        }
        const resolution = previousResolve
          ? previousResolve(context, moduleName, platform)
          : context.resolveRequest(context, moduleName, platform);
        if (resolution.type === 'sourceFile' && resolution.filePath.endsWith(logBox)) {
          return { type: 'sourceFile', filePath: logBoxStub };
        }
        return resolution;
      },
    },
    serializer: {
      ...serializer,
      getModulesRunBeforeMainModule: () => [require.resolve('@solid-native/renderer/setup')],
    },
  };
}

module.exports = { withSolidNative };
