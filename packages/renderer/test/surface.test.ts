import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, registerApp, setProp } from "../src";
import { FakeFabric, nextCommit } from "../src/testing";

interface NativeGlobals {
  RN$AppRegistry: { runApplication(appKey: string, params: object): void };
  RN$stopSurface(rootTag: number): void;
}
const native = globalThis as unknown as NativeGlobals;

let fabric: FakeFabric;

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  native.RN$stopSurface(1);
  native.RN$stopSurface(11);
});

function App(props: { label: string }) {
  const node = createElement("RCTView");
  setProp(node, "testID", props.label);
  return node as never;
}

describe("registerApp", () => {
  it("starts and stops surfaces the way bridgeless native calls them", async () => {
    registerApp("Main", App);

    native.RN$AppRegistry.runApplication("Main", { rootTag: 1, initialProps: { label: "first" }, fabric: true });
    native.RN$AppRegistry.runApplication("Main", { rootTag: 11, initialProps: { label: "second" }, fabric: true });
    await nextCommit();
    expect(fabric.findByTestID(1, "first").viewName).toBe("RCTView");
    expect(fabric.findByTestID(11, "second").viewName).toBe("RCTView");

    native.RN$stopSurface(1);
    expect(fabric.root(1)).toEqual([]);
    expect(fabric.findByTestID(11, "second")).toBeDefined();
  });

  it("replaces React's AppRegistry, which RN's environment setup installs first", () => {
    const reactRegistry = { runApplication() {} };
    native.RN$AppRegistry = reactRegistry;

    registerApp("Main", App);

    expect(native.RN$AppRegistry).not.toBe(reactRegistry);
  });

  it("never sends the dev-only __self and __source JSX props to native", async () => {
    registerApp("Main", () => {
      const node = createElement("RCTView");
      setProp(node, "testID", "view");
      setProp(node, "__self", globalThis);
      setProp(node, "__source", { fileName: "App.tsx", lineNumber: 1 });
      return node as never;
    });

    native.RN$AppRegistry.runApplication("Main", { rootTag: 1 });
    await nextCommit();

    expect(Object.keys(fabric.findByTestID(1, "view").props)).toEqual(["testID"]);
  });

  it("explains unknown app keys", () => {
    expect(() => native.RN$AppRegistry.runApplication("Missing", { rootTag: 1 })).toThrow(
      'No app registered as "Missing"',
    );
  });
});
