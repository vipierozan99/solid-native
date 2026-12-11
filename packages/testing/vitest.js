// @vipierozan99/solid-native-testing/vitest: the Vitest plugin for Solid Native components (docs/testing.md,
// "Testing an app"). Plain JavaScript: Vitest loads it with the config, before any transform.
//
//   import { defineConfig } from "vitest/config";
//   import { solidNative } from "@vipierozan99/solid-native-testing/vitest";
//   export default defineConfig({ plugins: [solidNative()] });
//
// What it sets up:
// - JSX compiled as Metro compiles it: Solid's universal transform onto @vipierozan99/solid-native-renderer,
//   with the babel preset's static styles and component names and locations.
// - Signals, memos and stores named after their variables, in every module of ours (the preset's
//   dev naming), so `state()` and diagnostics read as on the device.
// - The Solid Native packages compiled from their sources, wherever they're installed.
// - React Native's style converters run as they are (Flow stripped); the RN modules that can't
//   load in Node resolve to the renderer's stubs (@vipierozan99/solid-native-renderer/testing).
// - @vipierozan99/solid-native-animated without its native bridge (react-native-worklets can't load in
//   Node): `render` runs its UI graph in the test (installTestUIThread).
// - A setup file: a fake gesture handler module, and cleanup after each test.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { transformAsync } from "@babel/core";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const staticStyles = require("@vipierozan99/solid-native-babel-preset/static-styles.cjs");
const sourceNames = require("@vipierozan99/solid-native-babel-preset/source-names.cjs");
const primitiveNames = require("@vipierozan99/solid-native-babel-preset/primitive-names.cjs");
const stubsDir = path.join(path.dirname(require.resolve("@vipierozan99/solid-native-renderer/testing")), "react-native");

/** The renderer's stand-in for an RN module that can't load in Node. */
const rnStub = (name) => path.join(stubsDir, `${name}.ts`);

const STUBS = {
  "react-native/Libraries/Utilities/Platform": "Platform",
  "react-native/Libraries/Utilities/Dimensions": "Dimensions",
  "react-native/Libraries/Components/Sound/SoundManager": "SoundManager",
  "react-native/Libraries/Utilities/BackHandler": "BackHandler",
  "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter": "RCTDeviceEventEmitter",
  "react-native/Libraries/Image/resolveAssetSource": "resolveAssetSource",
  "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid": "StatusBarManager",
  "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS": "StatusBarManager",
  "react-native/Libraries/Components/Keyboard/NativeKeyboardObserver": "KeyboardObserver",
  "react-native/Libraries/Utilities/NativeAppearance": "Appearance",
  "react-native/Libraries/Utilities/Appearance": "AppearanceModule",
  "react-native/Libraries/Components/AccessibilityInfo/NativeAccessibilityInfo": "AccessibilityInfoModule",
  "react-native/Libraries/Components/Clipboard/Clipboard": "Clipboard",
  "react-native/Libraries/Utilities/PixelRatio": "PixelRatio",
  "react-native/Libraries/ReactNative/I18nManager": "I18nManager",
  "react-native/Libraries/AppState/AppState": "AppState",
  "react-native/Libraries/Linking/Linking": "Linking",
  "react-native/Libraries/Alert/Alert": "Alert",
  "react-native/Libraries/Vibration/Vibration": "Vibration",
  "react-native/Libraries/Share/Share": "Share",
  "react-native/Libraries/Components/ToastAndroid/ToastAndroid": "ToastAndroid",
  "react-native/Libraries/PermissionsAndroid/PermissionsAndroid": "PermissionsAndroid",
  "react-native/Libraries/Image/NativeImageLoaderAndroid": "ImageLoader",
};

// Without "browser", Node resolves solid-js to its server build, which has no reactivity.
const conditions = ["browser", "development"];

/** A file of ours to compile: the app's own, or a Solid Native package's (installed or linked). */
const ours = (id) => !id.includes("node_modules") || id.includes("/@vipierozan99/solid-native-");

/**
 * Compiles JSX the same way Metro does: Solid's universal transform targeting our renderer. Other
 * modules of ours only get their primitives named, and stay TypeScript for Vite.
 */
function solidUniversal() {
  return {
    name: "solid-native:jsx",
    enforce: "pre",
    async transform(code, id) {
      if (!ours(id)) return null;
      if (/\.[cm]?[jt]s$/.test(id)) {
        if (!code.includes("solid-js") && !code.includes("@solidjs/signals")) return null;
        const result = await transformAsync(code, {
          filename: id,
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          parserOpts: { plugins: /\.[cm]?ts$/.test(id) ? ["typescript"] : [] },
          plugins: [primitiveNames],
        });
        return result?.code ? { code: result.code, map: result.map } : null;
      }
      if (!/\.[jt]sx$/.test(id)) return null;
      const result = await transformAsync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        presets: [[require.resolve("@babel/preset-typescript"), { isTSX: true, allExtensions: true }]],
        plugins: [primitiveNames, staticStyles, sourceNames, [require.resolve("@solidjs/babel-plugin"), { moduleName: "@vipierozan99/solid-native-renderer", generate: "universal" }]],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

const EMPTY = "\0solid-native:empty";

/**
 * RN's style converters (the renderer's style.ts) run in tests as they are: their Flow types
 * stripped, and their CommonJS requires (mixed with imports) made imports. Also drops
 * @vipierozan99/solid-native-animated's native bridge.
 */
function rnFlow() {
  return {
    name: "solid-native:react-native",
    enforce: "pre",
    resolveId(source, importer) {
      // The animated package's native bridge loads react-native-worklets; tests run its UI graph
      // in-process instead (render installs it). The skia package's installs Skia's native module,
      // which tests replace with a fake (@vipierozan99/solid-native-skia/testing).
      if (source === "./native" && importer && /(?:[/\\]@vipierozan99[/\\]solid-native-|[/\\]packages[/\\])(animated|skia)[/\\]src[/\\]index\.ts$/.test(importer)) return EMPTY;
      // Core's UI-thread layer: the same, through its own bridge (installTestUILayer).
      if (source === "./ui/native" && importer && /(?:[/\\]@vipierozan99[/\\]solid-native-|[/\\]packages[/\\])core[/\\]src[/\\]index\.ts$/.test(importer)) return EMPTY;
      // Platform-specific files (`Platform.android.js`): Node knows no platforms. Platform itself
      // is the stub the components use.
      if (!importer?.includes("node_modules/react-native/Libraries/") || !source.startsWith(".")) return null;
      const target = path.resolve(path.dirname(importer), source);
      if (target.endsWith("Libraries/Utilities/Platform")) return rnStub("Platform");
      if (target.endsWith("Libraries/Utilities/Dimensions")) return rnStub("Dimensions");
      if (fs.existsSync(`${target}.android.js`)) return `${target}.android.js`;
      return null;
    },
    load(id) {
      return id === EMPTY ? "export {};" : null;
    },
    async transform(code, id) {
      // Core's imperative APIs (apis.ts, Image's functions) load RN's modules with `require` on
      // first use, which Vitest doesn't resolve through the stubs: imports of them instead.
      if (/(?:[/\\]@vipierozan99[/\\]solid-native-|[/\\]packages[/\\])core[/\\]src[/\\](?:apis\.ts|image\.tsx)$/.test(id)) {
        const imports = [];
        const out = code.replace(/\brequire\("(react-native\/Libraries\/[^"]+)"\)/g, (_, source) => {
          imports.push(source);
          return `__rn${imports.length - 1}`;
        });
        return imports.map((source, i) => `import * as __rn${i} from "${source}";\n`).join("") + out;
      }
      if (!/node_modules\/react-native\/Libraries\/(StyleSheet|Utilities)\/[^/]+\.js$/.test(id)) return null;
      const result = await transformAsync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        plugins: [
          [require.resolve("flow-parser/babel-plugin"), { parseLangTypes: "flow" }],
          require.resolve("@babel/plugin-transform-flow-strip-types"),
          requireToImport,
        ],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

/** `const x = require('m')` and `require('m').y` at any depth become imports of `m` (hoisted). */
function requireToImport({ types: t }) {
  return {
    visitor: {
      Program(program) {
        const imports = new Map();
        program.traverse({
          CallExpression(callPath) {
            const callee = callPath.get("callee");
            const [arg] = callPath.node.arguments;
            if (!callee.isIdentifier({ name: "require" }) || !t.isStringLiteral(arg) || callPath.scope.hasBinding("require")) return;
            let id = imports.get(arg.value);
            if (!id) imports.set(arg.value, (id = program.scope.generateUidIdentifier("req")));
            // A bare package (invariant) is CommonJS: require gives its default export.
            callPath.replaceWith(t.cloneNode(id));
          },
        });
        for (const [source, id] of imports) {
          const specifier = source.startsWith(".") ? t.importNamespaceSpecifier(id) : t.importDefaultSpecifier(id);
          program.unshiftContainer("body", t.importDeclaration([specifier], t.stringLiteral(source)));
        }
      },
    },
  };
}

/**
 * The Vitest plugin for testing Solid Native components.
 * @param {{ setup?: boolean, diagnostics?: "fail" | "off" }} [options] `setup: false` leaves out
 *   the setup file (the fake gesture module and cleanup after each test). `diagnostics: "fail"`
 *   fails a test that raised a dev warning (Solid's or Solid Native's, docs/diagnostics.md) it
 *   didn't allow with `allowDiagnostics`.
 * @returns {import("vite").Plugin[]}
 */
export function solidNative(options = {}) {
  const config = {
    name: "solid-native:config",
    config() {
      return {
        resolve: {
          conditions,
          alias: [
            // Bare 'react-native' (a library's source importing processColor): RN's index can't load.
            { find: /^react-native$/, replacement: rnStub("index") },
            ...Object.entries(STUBS).map(([find, name]) => ({ find, replacement: rnStub(name) })),
          ],
        },
        // RN's sources read it (dev-only checks); Metro defines it in the app.
        define: { __DEV__: "true", __SOLID_NATIVE_DIAGNOSTICS__: JSON.stringify(options.diagnostics ?? "off") },
        ssr: { resolve: { conditions, externalConditions: conditions } },
        test: {
          setupFiles: options.setup === false ? [] : [path.join(here, "src/setup.ts")],
          server: { deps: { inline: [/solid-js/, /@solidjs\//, /react-native\/Libraries/, /react-native-svg/, /@shopify\/react-native-skia/, /@vipierozan99\/solid-native-/] } },
        },
      };
    },
  };
  return [config, solidUniversal(), rnFlow()];
}
