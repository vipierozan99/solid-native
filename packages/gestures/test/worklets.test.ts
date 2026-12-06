import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "@babel/core";
import { describe, expect, it } from "vitest";

// The modules with worklets, compiled as Metro compiles them: the worklets plugin turns each
// worklet into a factory called at module load with what it closes over, so a worklet that uses
// one declared after it gets undefined. Tests import the TypeScript as it is and can't see that.

const require = createRequire(import.meta.url);

function load(file: string): Record<string, unknown> {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const code = transformSync(source, {
    babelrc: false,
    configFile: false,
    filename: file,
    presets: [require.resolve("@babel/preset-typescript")],
    plugins: [require.resolve("react-native-worklets/plugin"), require.resolve("@babel/plugin-transform-modules-commonjs")],
  })!.code!;
  const module = { exports: {} as Record<string, unknown> };
  new Function("module", "exports", "require", code)(module, module.exports, () => ({}));
  return module.exports;
}

describe("worklets, compiled", () => {
  it("routes a pan's events through the compiled router without anything missing", () => {
    const events = load("events.ts") as {
      routeGestureEvent(routes: unknown[], raw: unknown): void;
      Change: Record<string, number>;
    };
    const seen: [string, Record<string, unknown>][] = [];
    const callbacks = Object.fromEntries(
      ["onBegin", "onActivate", "onUpdate", "onDeactivate", "onFinalize"].map((name) => [name, (e: Record<string, unknown>) => seen.push([name, e])]),
    );
    const routes = [{ tag: 3, change: events.Change.Translation, callbacks }];
    const data = (translationX: number) => ({ translationX, translationY: 0, x: 0, y: 0, absoluteX: 0, absoluteY: 0 });
    events.routeGestureEvent(routes, { handlerTag: 3, state: 2, oldState: 0, handlerData: data(0) });
    events.routeGestureEvent(routes, { handlerTag: 3, state: 4, oldState: 2, handlerData: data(0) });
    events.routeGestureEvent(routes, { handlerTag: 3, state: 4, handlerData: data(12) });
    events.routeGestureEvent(routes, { handlerTag: 3, state: 4, handlerData: data(20) });
    events.routeGestureEvent(routes, { handlerTag: 3, state: 5, oldState: 4, handlerData: data(20) });
    expect(seen.map(([name]) => name)).toEqual(["onBegin", "onActivate", "onUpdate", "onUpdate", "onDeactivate", "onFinalize"]);
    expect(seen[3]![1]).toMatchObject({ translationX: 20, changeX: 8 });
  });

  it("compiles the state manager", () => {
    const state = load("state.ts") as { GestureStateManager: Record<string, unknown> };
    expect(Object.keys(state.GestureStateManager)).toEqual(["activate", "fail", "deactivate"]);
  });
});
