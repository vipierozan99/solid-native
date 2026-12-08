import { transformSync } from "@babel/core";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
// @ts-expect-error CommonJS without types
import sourceNames from "../source-names.cjs";

// Resolved here: Babel resolves names from `cwd`, which is the fake project.
const require = createRequire(import.meta.url);

function compile(source: string): string {
  const result = transformSync(source, {
    filename: "/app/src/Screen.tsx",
    cwd: "/app",
    babelrc: false,
    configFile: false,
    presets: [[require.resolve("@babel/preset-typescript"), { isTSX: true, allExtensions: true }]],
    plugins: [sourceNames, [require.resolve("@solidjs/babel-plugin"), { moduleName: "@vipierozan99/solid-native-renderer", generate: "universal" }]],
  });
  return result!.code!;
}

describe("source-names", () => {
  it("passes a component call its tag and location, relative to the project", () => {
    const code = compile(`export const A = () => <View>\n  <Home x={1} />\n</View>;`);
    expect(code).toContain(`}, "Home", "src/Screen.tsx:2:3")`);
    expect(code).toContain(`}, "View", "src/Screen.tsx:1:24")`);
    expect(code).not.toContain("$$sn");
  });

  it("names member tags as written, and keeps spreads' props clean", () => {
    const code = compile(`export const A = (p: object) => <Ui.Button {...p} a={1} />;`);
    expect(code).toMatch(/_\$createComponent\(Ui\.Button, _\$mergeProps\(p, \{\s*a: 1\s*\}\), "Ui\.Button", "src\/Screen\.tsx:1:33"\)/);
    expect(code).not.toContain("$$sn");
  });

  it("leaves elements alone", () => {
    const code = compile(`export const A = () => <view />;`);
    expect(code).toContain(`_$createElement("view")`);
    expect(code).not.toContain("$$sn");
  });
});
