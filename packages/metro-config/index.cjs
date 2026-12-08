// @ts-check
const path = require('path');

/**
 * Metro config for a Solid Native app (docs/dx.md):
 *
 *   const { getDefaultConfig } = require('@react-native/metro-config');
 *   const { withSolidNative } = require('@vipierozan99/solid-native-metro-config');
 *   module.exports = withSolidNative(getDefaultConfig(__dirname));
 *
 * - Runs `@vipierozan99/solid-native-renderer/setup` before the app's entry, instead of RN's InitializeCore,
 *   which loads React.
 * - Resolves RN's LogBox to the renderer's stub: LogBox imports React, and RN requires it in
 *   dev. The stub feeds the dev error overlay.
 * - Resolves 'react-native', imported by libraries (react-native-worklets, Expo's runtime and
 *   modules), to its React-free APIs (react-native-without-react.js): the package index would
 *   pull React's renderers and components into the bundle.
 *
 * - Runs each module's top-level code outside any Solid owner (module-owner.js): with inline
 *   requires, it would run under the owner of the component that first used the module.
 * - Resolves Solid to its development build in dev bundles.
 * - Collapses framework frames (node_modules, the Solid Native packages) in the stacks Metro
 *   symbolicates for the dev overlay, so it shows the app's own code first.
 *
 * Works on Expo's Metro config too (`expo/metro-config`'s getDefaultConfig in place of RN's),
 * for `expo start` and Expo's builds.
 *
 * In a monorepo, pass `root` (the workspace root) to watch it and resolve from its
 * node_modules.
 *
 * - Resolves from the app's node_modules too, from anywhere: the renderer optionally requires
 *   @vipierozan99/solid-native-gestures (RNGH's root view around every surface) and @vipierozan99/solid-native-core (the
 *   dev overlay), which it doesn't depend on. Where the renderer's real path isn't under the app
 *   (a workspace link, pnpm's store), they'd be missing without it.
 *
 * @param {import('metro-config').InputConfigT} config
 * @param {{ root?: string, devtools?: boolean }} [options] `devtools: false` leaves RN DevTools as RN ships it (no Elements tab).
 */
function withSolidNative(config, options = {}) {
  const logBox = path.join('react-native', 'Libraries', 'LogBox', 'LogBox.js');
  const reactNative = `${path.sep}node_modules${path.sep}react-native${path.sep}`;
  const logBoxStub = require.resolve('@vipierozan99/solid-native-renderer/logbox-stub');
  const withoutReact = path.join(__dirname, 'react-native-without-react.js');
  const setup = require.resolve('@vipierozan99/solid-native-renderer/setup');
  const resolver = config.resolver ?? {};
  const previousResolve = resolver.resolveRequest;
  const serializer = config.serializer ?? {};
  const symbolicator = config.symbolicator ?? {};
  const previousCustomizeFrame = symbolicator.customizeFrame;
  // RN DevTools' Elements tab, for the dev server this config is loaded by (devtools.cjs).
  if (options.devtools !== false) require('./devtools.cjs').installDevtools(config.projectRoot ?? process.cwd());

  return {
    ...config,
    ...(options.root ? { watchFolders: [...(config.watchFolders ?? []), options.root] } : {}),
    resolver: {
      ...resolver,
      nodeModulesPaths: [
        ...(resolver.nodeModulesPaths ?? []),
        ...(config.projectRoot ? [path.join(config.projectRoot, 'node_modules')] : []),
        ...(options.root ? [path.join(options.root, 'node_modules')] : []),
      ],
      resolveRequest(context, moduleName, platform) {
        if (!context.originModulePath.includes(reactNative)) {
          if (moduleName === 'react-native' || moduleName === 'react-native/unstable-internals-do-not-use') {
            return { type: 'sourceFile', filePath: withoutReact };
          }
          // RN's environment setup, which a library may load to be sure it ran (Expo's runtime,
          // expo/build/winter): the renderer's setup has run instead, before the entry. Metro runs
          // a module once, so this loads nothing.
          if (moduleName === 'react-native/setup-env' || moduleName === 'react-native/Libraries/Core/InitializeCore') {
            return { type: 'sourceFile', filePath: setup };
          }
        }
        // Solid's dev build in dev bundles: its warnings (reactivity diagnostics, with links to
        // the docs) and its devtools API (DEV). Metro sets no 'development' condition itself.
        if (context.dev && (moduleName === 'solid-js' || moduleName.startsWith('solid-js/') || moduleName.startsWith('@solidjs/'))) {
          context = { ...context, unstable_conditionNames: [...context.unstable_conditionNames, 'development'] };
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
      getModulesRunBeforeMainModule: () => [setup],
      getPolyfills: (/** @type {{ platform: string | null }} */ options) => [
        ...(serializer.getPolyfills?.(options) ?? []),
        path.join(__dirname, 'module-owner.js'),
      ],
    },
    symbolicator: {
      ...symbolicator,
      async customizeFrame(frame) {
        const previous = (await previousCustomizeFrame?.(frame)) ?? {};
        const file = frame.file ?? '';
        return { ...previous, collapse: Boolean(previous.collapse) || isFramework(file) };
      },
    },
  };
}

const nodeModules = `${path.sep}node_modules${path.sep}`;
/** @type {Map<string, boolean>} */
const solidNativeDirs = new Map();

/**
 * Framework code, collapsed in the dev overlay's stacks: anything under node_modules, and any
 * `@vipierozan99/solid-native-*` package wherever it lives (packages/* in this repo's workspace): the nearest
 * package.json above the file that has a name names the package.
 */
function isFramework(/** @type {string} */ file) {
  if (!file) return false;
  return file.includes(nodeModules) || inSolidNativePackage(path.dirname(file));
}

function inSolidNativePackage(/** @type {string} */ dir) {
  const known = solidNativeDirs.get(dir);
  if (known !== undefined) return known;
  const fs = require('fs');
  const manifest = path.join(dir, 'package.json');
  /** @type {unknown} */
  let name;
  if (fs.existsSync(manifest)) {
    try {
      name = JSON.parse(fs.readFileSync(manifest, 'utf8')).name;
    } catch {}
  }
  // A package.json without a name (`{ "type": "module" }` in a subfolder) isn't a package's root.
  const result =
    typeof name === 'string' ? name.startsWith('@vipierozan99/solid-native-') : path.dirname(dir) !== dir && inSolidNativePackage(path.dirname(dir));
  solidNativeDirs.set(dir, result);
  return result;
}

module.exports = { withSolidNative, isFramework };
