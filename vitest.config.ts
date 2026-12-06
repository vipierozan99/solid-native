import { fileURLToPath } from "node:url";
import { transformAsync } from "@babel/core";
import { defineConfig, type Plugin } from "vitest/config";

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
          ["@solidjs/babel-plugin", { moduleName: "@solid-native/renderer", generate: "universal" }],
        ],
      });
      return result?.code ? { code: result.code, map: result.map } : null;
    },
  };
}

// Without "browser", Node resolves solid-js to its server build, which has no reactivity.
const conditions = ["browser", "development"];

// RN's Flow sources can't load under Node; components' deep imports get stubs instead.
const rnStub = (name: string) => fileURLToPath(new URL(`packages/renderer/src/testing/react-native/${name}.ts`, import.meta.url));

export default defineConfig({
  plugins: [solidUniversal()],
  resolve: {
    conditions,
    alias: {
      "react-native/Libraries/Utilities/Platform": rnStub("Platform"),
      "react-native/Libraries/Utilities/Dimensions": rnStub("Dimensions"),
      "react-native/Libraries/Components/Sound/SoundManager": rnStub("SoundManager"),
      "react-native/Libraries/Utilities/BackHandler": rnStub("BackHandler"),
      "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter": rnStub("RCTDeviceEventEmitter"),
      "react-native/Libraries/Image/resolveAssetSource": rnStub("resolveAssetSource"),
      "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid": rnStub("StatusBarManager"),
      "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS": rnStub("StatusBarManager"),
      "react-native/Libraries/Components/Keyboard/NativeKeyboardObserver": rnStub("KeyboardObserver"),
      "react-native/Libraries/Utilities/NativeAppearance": rnStub("Appearance"),
    },
  },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    include: ["{packages,apps}/*/test/**/*.test.{ts,tsx}"],
    setupFiles: ["packages/gestures/test/setup.ts"],
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
});
