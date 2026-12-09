import { createRequire } from "node:module";
import path from "node:path";
import { transformSync } from "@babel/core";
import { describe, expect, it } from "vitest";

const plugin = createRequire(import.meta.url)("../babel.cjs");

const compile = (code: string, filename = "app.js") =>
  transformSync(code, {
    babelrc: false,
    configFile: false,
    plugins: [plugin],
    parserOpts: { plugins: ["jsx"] },
    filename,
  })!.code!;

describe("babel plugin", () => {
  it("rejects a JS signal read inside a worklet", () => {
    expect(() =>
      compile(`
        import { createSignal } from "solid-js";
        const [count, setCount] = createSignal(0);
        function frame() {
          "worklet";
          return count() + 1;
        }
      `),
    ).toThrow(/"count" comes from createSignal \(solid-js\)/);
  });

  it("rejects memos, stores and renamed imports, also in nested functions", () => {
    expect(() =>
      compile(`
        import { createMemo as memo } from "solid-js";
        const doubled = memo(() => 2);
        const w = () => { "worklet"; return [1].map(() => doubled()); };
      `),
    ).toThrow(/"doubled" comes from createMemo/);
    expect(() =>
      compile(`
        import { createStore } from "solid-js";
        const [state] = createStore({ x: 1 });
        const w = () => { "worklet"; return state.x; };
      `),
    ).toThrow(/"state" comes from createStore/);
  });

  it("allows passing a signal or setter to scheduleOnRN, and leaves other code alone", () => {
    const out = compile(`
      import { createSignal } from "solid-js";
      import { scheduleOnRN } from "react-native-worklets";
      const [count, setCount] = createSignal(0);
      const local = 1;
      const w = (n) => { "worklet"; scheduleOnRN(setCount, n + local); };
      const js = () => count() + 1;
    `);
    expect(out).toContain("scheduleOnRN(setCount, n + local)");
  });

  it("ignores locals that shadow a signal's name", () => {
    expect(() =>
      compile(`
        import { createSignal } from "solid-js";
        const [count] = createSignal(0);
        const w = () => { "worklet"; const count = () => 2; return count(); };
      `),
    ).not.toThrow();
  });

  it("makes createUIMemo's function a worklet", () => {
    const out = compile(`
      import { createUIMemo } from "@vipierozan99/solid-native-animated";
      const a = createUIMemo(() => x() * 2);
      const b = createUIMemo(function () { return 1; });
    `);
    expect(out).toContain('createUIMemo(() => {\n  "worklet";\n\n  return x() * 2;\n})');
    expect(out).toMatch(/function \(\) \{\n  "worklet";/);
  });

  it("makes createUIEffect's function a worklet", () => {
    const out = compile(`
      import { createUIEffect } from "@vipierozan99/solid-native-animated";
      createUIEffect(() => { draw(x()); });
    `);
    expect(out).toContain('createUIEffect(() => {\n  "worklet";\n\n  draw(x());\n})');
  });

  it("checks createUIMemo's function once it's a worklet", () => {
    expect(() =>
      compile(`
        import { createSignal } from "solid-js";
        import { createUIMemo } from "@vipierozan99/solid-native-animated";
        const [count] = createSignal(0);
        const a = createUIMemo(() => count() * 2);
      `),
    ).toThrow(/"count" comes from createSignal/);
  });

  it("makes on<Event>UI props' functions worklets", () => {
    const out = compile(`const v = <View onScrollUI={(e) => y.set(e.contentOffset.y)} onScroll={(e) => log(e)} />;`);
    expect(out).toContain('onScrollUI={e => {\n  "worklet";\n\n  return y.set(e.contentOffset.y);\n}}');
    expect(out).toContain("onScroll={e => log(e)}");
  });

  it("makes TextInput's controller (onChangeUI) a worklet, and leaves format props alone", () => {
    const out = compile(`
      import { TextInput } from "@vipierozan99/solid-native-core";
      const a = <TextInput onChangeUI={(next) => next.text.toUpperCase()} />;
      const b = <Other format={(text) => text.trim()} />;
    `);
    expect(out).toContain('onChangeUI={next => {\n  "worklet";\n\n  return next.text.toUpperCase();\n}}');
    expect(out).toContain("format={text => text.trim()}");
  });

  it("makes a function this file names there a worklet, also through a ternary or &&", () => {
    const out = compile(`
      import { createUIMemo } from "@vipierozan99/solid-native-animated";
      const double = () => x() * 2;
      function frame(e) { y.set(e.height); }
      const settle = (e) => y.set(0);
      const a = createUIMemo(double);
      const v = <View onMoveUI={android ? frame : undefined} onEndUI={ready && settle} />;
    `);
    expect(out).toContain('const double = () => {\n  "worklet";');
    expect(out).toContain('function frame(e) {\n  "worklet";');
    expect(out).toContain('const settle = e => {\n  "worklet";');
  });

  it("leaves a name it can't see the function of: reassigned, or from elsewhere", () => {
    const out = compile(`
      import { createUIMemo } from "@vipierozan99/solid-native-animated";
      import { shared } from "./shared";
      let later = () => 1;
      later = () => 2;
      const a = createUIMemo(later);
      const b = createUIMemo(shared);
    `);
    expect(out).not.toContain('"worklet"');
  });

  it("in animated's own files, takes createUIMemo from its modules", () => {
    const own = path.join(__dirname, "../../animated/src/keyboard.tsx");
    const out = compile(`import { createUIMemo } from "./core";\nconst h = createUIMemo(() => height());`, own);
    expect(out).toContain('"worklet"');
    // An app's file with a module of its own named `core` isn't this package.
    expect(compile(`import { createUIMemo } from "./core";\nconst h = createUIMemo(() => height());`)).not.toContain('"worklet"');
  });
});
