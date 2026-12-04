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

export default defineConfig({
  plugins: [solidUniversal()],
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: conditions } },
  test: {
    include: ["{packages,apps}/*/test/**/*.test.{ts,tsx}"],
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
});
