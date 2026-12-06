import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createMemo, createRoot, createSignal, flush, getOwner } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { evaluatingModule, installModuleScope } from "../src/module-scope";

const polyfill = readFileSync(fileURLToPath(new URL("../../metro-config/module-owner.js", import.meta.url)), "utf8");
type Factory = (...args: unknown[]) => void;
const g = globalThis as Record<string, unknown>;

/** Metro's define, as the require polyfill has it, then module-owner.js run over it. */
function metro() {
  const factories = new Map<number, Factory>();
  g.__d = (factory: Factory, id: number) => factories.set(id, factory);
  new Function("global", polyfill)(globalThis);
  const define = g.__d as (factory: Factory, id: number) => void;
  return { define, run: (id: number) => factories.get(id)!() };
}

afterEach(() => {
  delete g.__d;
  delete g.__solidNativeRunModule;
});

describe("module scope", () => {
  it("runs a module first loaded during a render outside the component's owner", () => {
    installModuleScope();
    const { define, run } = metro();
    const [count, setCount] = createSignal(1);
    let doubled!: () => number;
    let owner: unknown = "unset";
    let during = false;
    // A module whose top-level code makes a memo, as `export const doubled = createMemo(...)`.
    define(() => {
      owner = getOwner();
      during = evaluatingModule();
      doubled = createMemo(() => count() * 2);
    }, 1);

    // Inline requires: the component's body is what first loads it.
    const dispose = createRoot((dispose) => {
      run(1);
      return dispose;
    });
    expect(owner).toBeNull();
    expect(during).toBe(true);
    expect(evaluatingModule()).toBe(false);

    // The component goes away; the module's memo stays live.
    dispose();
    setCount(5);
    flush();
    expect(doubled()).toBe(10);
  });

  it("runs factories as they are until the renderer's setup has installed the runner", () => {
    const { define, run } = metro();
    let owner: unknown = "unset";
    define(() => (owner = getOwner()), 1);
    createRoot(() => run(1));
    expect(owner).not.toBeNull();
  });

  it("wraps Metro's define once", () => {
    metro();
    const once = g.__d;
    new Function("global", polyfill)(globalThis);
    expect(g.__d).toBe(once);
  });
});
