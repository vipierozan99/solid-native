import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { transformAsync } from "@babel/core";
import { defineConfig, type Plugin } from "vitest/config";

const staticStyles = createRequire(import.meta.url)("./packages/babel-preset/static-styles.cjs");

// Compiles JSX the same way Metro will: Solid's universal transform targeting our renderer.
function solidUniversal(): Plugin {
  return {
    name: "solid-universal",
    enforce: "pre",
    async transform(code, id) {
      if (!/\.[jt]sx$/.test(id) || id.includes("node_modules")) return null;
      const result = await transformAsync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        presets: [["@babel/preset-typescript", { isTSX: true, allExtensions: true }]],
        plugins: [
          staticStyles,
          ["@solidjs/babel-plugin", { moduleName: "@solid-native/renderer", generate: "universal" }],
        ],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

// RN's style converters (packages/renderer/src/style.ts) run in tests as they are: their Flow
// types stripped, and their CommonJS requires (mixed with imports) made imports.
function rnFlow(): Plugin {
  return {
    name: "rn-flow",
    enforce: "pre",
    // Platform-specific files (`Platform.android.js`): Node knows no platforms. Platform itself
    // is the stub the components use.
    resolveId(source, importer) {
      if (!importer?.includes("node_modules/react-native/Libraries/") || !source.startsWith(".")) return null;
      const target = path.resolve(path.dirname(importer), source);
      if (target.endsWith("Libraries/Utilities/Platform")) return rnStub("Platform");
      if (target.endsWith("Libraries/Utilities/Dimensions")) return rnStub("Dimensions");
      if (fs.existsSync(`${target}.android.js`)) return `${target}.android.js`;
      return null;
    },
    async transform(code, id) {
      if (!/node_modules\/react-native\/Libraries\/(StyleSheet|Utilities)\/[^/]+\.js$/.test(id)) return null;
      const result = await transformAsync(code, {
        filename: id,
        babelrc: false,
        configFile: false,
        sourceMaps: true,
        plugins: [["flow-parser/babel-plugin", { parseLangTypes: "flow" }], "@babel/plugin-transform-flow-strip-types", requireToImport],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

// `const x = require('m')` and `require('m').y` at any depth become imports of `m` (hoisted).
function requireToImport({ types: t }: typeof import("@babel/core")): import("@babel/core").PluginObj {
  return {
    visitor: {
      Program(program) {
        const imports = new Map<string, import("@babel/types").Identifier>();
        program.traverse({
          CallExpression(path) {
            const callee = path.get("callee");
            const [arg] = path.node.arguments;
            if (!callee.isIdentifier({ name: "require" }) || !t.isStringLiteral(arg) || path.scope.hasBinding("require")) return;
            let id = imports.get(arg.value);
            if (!id) imports.set(arg.value, (id = program.scope.generateUidIdentifier("req")));
            // A bare package (invariant) is CommonJS: require gives its default export.
            path.replaceWith(t.cloneNode(id));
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

// Without "browser", Node resolves solid-js to its server build, which has no reactivity.
const conditions = ["browser", "development"];

// RN's Flow sources can't load under Node; components' deep imports get stubs instead.
const rnStub = (name: string) => fileURLToPath(new URL(`packages/renderer/src/testing/react-native/${name}.ts`, import.meta.url));

export default defineConfig({
  plugins: [solidUniversal(), rnFlow()],
  resolve: {
    conditions,
    alias: [
      // Bare 'react-native' only (a library's source importing processColor): RN's index can't load.
      { find: /^react-native$/, replacement: rnStub("index") },
      { find: "react-native/Libraries/Utilities/Platform", replacement: rnStub("Platform") },
      { find: "react-native/Libraries/Utilities/Dimensions", replacement: rnStub("Dimensions") },
      { find: "react-native/Libraries/Components/Sound/SoundManager", replacement: rnStub("SoundManager") },
      { find: "react-native/Libraries/Utilities/BackHandler", replacement: rnStub("BackHandler") },
      { find: "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter", replacement: rnStub("RCTDeviceEventEmitter") },
      { find: "react-native/Libraries/Image/resolveAssetSource", replacement: rnStub("resolveAssetSource") },
      { find: "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid", replacement: rnStub("StatusBarManager") },
      { find: "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS", replacement: rnStub("StatusBarManager") },
      { find: "react-native/Libraries/Components/Keyboard/NativeKeyboardObserver", replacement: rnStub("KeyboardObserver") },
      { find: "react-native/Libraries/Utilities/NativeAppearance", replacement: rnStub("Appearance") },
      { find: "react-native/Libraries/Utilities/Appearance", replacement: rnStub("AppearanceModule") },
    ],
  },
  // RN's sources read it (dev-only checks); Metro defines it in the app.
  define: { __DEV__: "true" },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    include: ["{packages,apps}/*/test/**/*.test.{ts,tsx}"],
    setupFiles: ["packages/gestures/test/setup.ts"],
    server: { deps: { inline: [/solid-js/, /@solidjs\//, /react-native\/Libraries/, /react-native-svg/] } },
  },
});
