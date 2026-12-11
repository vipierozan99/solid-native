import { transformSync } from "@babel/core";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error CommonJS without types
import primitiveNames from "../primitive-names.cjs";

const require = createRequire(import.meta.url);

function compile(source: string, filename = "/app/src/state.ts"): string {
  const result = transformSync(source, {
    filename,
    cwd: "/app",
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["typescript"] },
    plugins: [primitiveNames],
  });
  return result!.code!;
}

/** The `{ name, loc }` each call got, in order. */
function names(code: string): string[] {
  return [...code.replace(/\s+/g, " ").matchAll(/name: "([^"]*)"(?:, loc: "([^"]*)")?/g)].map((m) => (m[2] ? `${m[1]} @${m[2]}` : m[1]!));
}

const header = `import { createSignal, createMemo, createStore, createProjection } from "solid-js";\n`;

describe("primitive-names", () => {
  // The names Solid's own pass (`transformSourceNames` in @solidjs/compiler 2.0.4) gives this file.
  it("names the example's todos as Solid's pass does", () => {
    const file = fileURLToPath(new URL("../../../apps/example/src/todo/todos.ts", import.meta.url));
    const code = compile(readFileSync(file, "utf8"), "/app/src/todo/todos.ts");
    expect(names(code).map((n) => n.split(" @")[0])).toEqual([
      "createTodos.todos",
      "createTodos.filter",
      "createTodos.visible",
      "createTodos.activeCount",
      "createTodos.doneCount",
    ]);
    expect(names(code)[0]).toMatch(/ @src\/todo\/todos\.ts:\d+:\d+$/);
  });

  it("takes the variable, the pattern's first element, a property key or a class field", () => {
    const code = compile(
      header +
        `const count = createSignal(0);
const [todos, setTodos] = createStore({ list: [] });
const obj = { field: createSignal(1), "quoted-key": createSignal(2), [k]: createSignal(3) };
class Store { sig = createSignal(0); #hidden = createSignal(0); }
const [, hole] = createSignal(0);
foo(createSignal(0));`,
    );
    expect(names(code)).toEqual([
      "count @src/state.ts:2:15",
      "todos @src/state.ts:3:27",
      "field @src/state.ts:4:22",
      "quoted-key @src/state.ts:4:53",
      "sig @src/state.ts:5:21",
    ]);
  });

  it("prefixes the nearest named function, unless it's a component", () => {
    const code = compile(
      header +
        `export function createCounter() {
  const [value] = createSignal(0);
  [1].map(() => { const [cb] = createSignal(0); });
  const inner = () => { const [deep] = createSignal(0); };
}
function Counter() { const [n] = createSignal(0); const x = () => { const [m] = createSignal(0); }; }
const o = { method() { const [mm] = createSignal(0); }, Bar: () => { const [b] = createSignal(0); } };
export default function () { const [anon] = createSignal(0); }`,
    );
    expect(names(code).map((n) => n.split(" @")[0])).toEqual(["createCounter.value", "createCounter.cb", "inner.deep", "n", "x.m", "method.mm", "b", "anon"]);
  });

  it("only touches Solid's imports, through aliases and namespaces", () => {
    const code = compile(
      `import { createSignal as signal } from "solid-js";
import * as S from "@solidjs/signals";
import { createSignal } from "other";
const a = signal(0);
const b = S.createMemo(() => 1);
const c = createSignal(0);
function shadow(signal: any) { const d = signal(0); }`,
    );
    expect(names(code).map((n) => n.split(" @")[0])).toEqual(["a", "b"]);
  });

  it("places options where each primitive takes them, and keeps what's given", () => {
    const code = compile(
      header +
        `const a = createSignal();
const b = createProjection(fn);
const c = createMemo(() => 1, { equals: false });
const d = createSignal(0, { name: "explicit" });
const e = createSignal(0, opts);
const f = createSignal(0, { ...opts });
const g = createMemo(() => 1, undefined, {});
const h = createSignal<number>(0) as any;`,
    );
    expect(code).toContain(`const a = createSignal(void 0, {`);
    expect(code).toContain(`const b = _snStore(createProjection(fn, void 0, {`);
    expect(code).toMatch(/equals: false,\s*name: "c"/);
    expect(code).toContain(`const e = createSignal(0, opts);`);
    expect(code).toContain(`const f = createSignal(0, {\n  ...opts\n});`);
    expect(code).toContain(`const g = createMemo(() => 1, undefined, {});`);
    expect(names(code).map((n) => n.split(" @")[0])).toEqual(["a", "b", "c", "explicit", "h"]);
  });

  it("names a store's second argument only when it's options, not a derived store's seed", () => {
    const code = compile(
      header +
        `const a = createStore(fn);
const b = createStore(fn, { list: [] });
const c = createStore({}, { shallow: true });
const d = createStore({}, {});`,
    );
    expect(names(code).map((n) => n.split(" @")[0])).toEqual(["a", "c"]);
    expect(code).toContain(`const b = createStore(fn, {\n  list: []\n});`);
  });

  it("hands each named store to the test agent, with its name and location", () => {
    const code = compile(
      header +
        `const [todos, setTodos] = createStore({ list: [] });
const p = createProjection((d) => {}, {});
const dynamic = createStore({}, { name: "x" + 1 });`,
    );
    expect(code).toMatch(/const \[todos, setTodos\] = _snStore\(createStore\(\{[^]*?\}\), "todos", "src\/state.ts:2:27"\);/);
    expect(code).toMatch(/const p = _snStore\(createProjection\([^]*?\), "p", "src\/state.ts:3:11"\);/);
    // A name only known at run time isn't handed over.
    expect(code).toMatch(/const dynamic = createStore\(/);
    const registered: unknown[][] = [];
    const run = new Function("globalThis", code.replace(/^import .*$/m, "const createStore = (v) => [v, () => {}], createProjection = () => ({}), createSignal = (v) => [v], createMemo = (f) => f;") + "\nreturn todos;");
    expect(run({ __SOLID_NATIVE_STORE__: (s: unknown, ...rest: unknown[]) => (registered.push(rest), s) })).toEqual({ list: [] });
    expect(registered).toEqual([["todos", "src/state.ts:2:27"], ["p", "src/state.ts:3:11"]]);
    // Without the agent, the result as is.
    expect(run({})).toEqual({ list: [] });
  });

  it("leaves Solid Native's own sources alone, but not their tests", () => {
    const source = header + `const count = createSignal(0);`;
    const at = (relative: string) => compile(source, fileURLToPath(new URL(`../../${relative}`, import.meta.url)));
    expect(at("core/src/state.ts")).not.toContain("name:");
    expect(at("core/test/state.test.ts")).toContain(`name: "count"`);
  });

  it("is in the preset's dev builds only, on .ts modules too", () => {
    const source = header + `const count = createSignal(0);`;
    const preset = (envName: string) =>
      transformSync(source, {
        filename: "/app/src/state.ts",
        cwd: "/app",
        babelrc: false,
        configFile: false,
        envName,
        presets: [[require.resolve("../index.cjs"), { worklets: false }]],
      })!.code!;
    expect(preset("development")).toMatch(/name:\s*"count",\s*loc:\s*"src\/state.ts:2:15"/);
    expect(preset("production")).not.toMatch(/name:/);
  });
});
