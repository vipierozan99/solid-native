import { transformSync } from "@babel/core";
import { describe, expect, it } from "vitest";
// @ts-expect-error CommonJS without types
import staticStyles from "../static-styles.cjs";

function compile(source: string): string {
  const result = transformSync(source, {
    filename: "/app/src/Screen.tsx",
    babelrc: false,
    configFile: false,
    presets: [["@babel/preset-typescript", { isTSX: true, allExtensions: true }]],
    plugins: [staticStyles, ["@solidjs/babel-plugin", { moduleName: "@vipierozan99/solid-native-renderer", generate: "universal" }]],
  });
  return result!.code!;
}

const header = `import { StyleSheet, View } from "@vipierozan99/solid-native-core";\nconst styles = StyleSheet.create({ a: { padding: 1 }, b: { margin: 1 } });\n`;

describe("static-styles", () => {
  it("passes a sheet's styles as values: no getter, so no effect", () => {
    const code = compile(`${header}export const A = () => <View style={styles.a} />;`);
    expect(code).toMatch(/const (_\w+) = styles\.a;[\s\S]*style: \1\b/);
    expect(code).not.toContain("get style");
  });

  it("does so inside a function child too (a <For>'s row), where Solid drops its @static marker", () => {
    const code = compile(`${header}import { For } from "solid-js";\nexport const A = (props: { rows: number[] }) => <View><For each={props.rows}>{() => <View style={styles.a} />}</For></View>;`);
    expect(code).not.toContain("get style");
  });

  it("declares each hoisted style once, after its sheet", () => {
    const code = compile(`${header}export const A = () => <View style={styles.a}><View style={styles.a} /></View>;`);
    expect(code.match(/= styles\.a;/g)).toHaveLength(1);
    expect(code.indexOf("= styles.a;")).toBeGreaterThan(code.indexOf("StyleSheet.create"));
  });

  it("marks arrays of a sheet's styles, with empty entries", () => {
    const code = compile(`${header}export const A = () => <View style={[styles.a, styles["b"], null, false]} />;`);
    expect(code).not.toContain("get style");
  });

  it("names a sheet's styles inside mixed expressions, so a UI value next to them stays static", () => {
    const code = compile(`${header}export const A = (x: unknown) => <View style={[styles.a, { opacity: x }]} />;`);
    expect(code).not.toContain("get style");
    expect(code).toMatch(/const _\w+ = styles\.a;/);
  });

  it("can't help a spread: Solid's compiler takes any spread as dynamic", () => {
    const code = compile(`${header}export const A = (x: unknown) => <View style={{ ...styles.a, opacity: x }} />;`);
    expect(code).toContain("get style");
  });

  it("names them when the rest is reactive too: the effect then doesn't read the sheet", () => {
    const code = compile(`${header}export const A = (props: { o: number }) => <View style={[styles.a, { opacity: props.o }]} />;`);
    expect(code).toContain("get style");
    expect(code).toMatch(/return \[_\w+, \{/);
  });

  it("leaves a write to a sheet's style alone", () => {
    const code = compile(`${header}export const A = () => <View ref={() => (styles.a = {})} />;`);
    expect(code).toContain("styles.a = {}");
  });

  it("leaves anything that can change as a getter", () => {
    for (const style of ["[styles.a, props.on && styles.b]", "other.a", "mutable.a", "styles[key]"]) {
      const code = compile(
        `${header}let mutable = StyleSheet.create({ a: {} });\nconst other = { a: {} };\nexport const A = (props: { on: boolean }, key: "a") => <View style={${style}} />;`,
      );
      expect(code, style).toContain("get style");
    }
  });

  it("only trusts StyleSheet from @vipierozan99/solid-native-core", () => {
    const code = compile(`import { StyleSheet } from "./mine";\nimport { View } from "@vipierozan99/solid-native-core";\nconst styles = StyleSheet.create({ a: {} });\nexport const A = () => <View style={styles.a} />;`);
    expect(code).toContain("get style");
  });
});
