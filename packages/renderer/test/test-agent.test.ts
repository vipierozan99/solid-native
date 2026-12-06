import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement, insert, render, setProp } from "../src";
import { addIdleCheck, installTestAgent, noteInput, TEST_BINDING, type TestAgent } from "../src/test-agent";
import { FakeFabric, nextCommit } from "../src/testing";

let fabric: FakeFabric;
let dispose: (() => void) | undefined;
const agent = () => (globalThis as unknown as { __SOLID_NATIVE_TEST__: TestAgent }).__SOLID_NATIVE_TEST__;

beforeEach(() => {
  fabric = new FakeFabric().install();
  installTestAgent();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete (globalThis as Record<string, unknown>)[TEST_BINDING];
});

function idle(timeout: number, afterInput?: number): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    (globalThis as Record<string, unknown>)[TEST_BINDING] = (payload: string) => resolve(JSON.parse(payload));
    agent().idle(1, timeout, afterInput);
  });
}

describe("test agent", () => {
  it("finds nodes by testID, with their committed props, layout and text", async () => {
    dispose = render(() => {
      const box = createElement("RCTView");
      setProp(box, "testID", "box");
      setProp(box, "style", { opacity: 0.5 });
      setProp(box, "onLayout", () => {});
      const text = createElement("RCTText");
      insert(text, "Hello");
      insert(box, text);
      return box as never;
    }, 1);
    await nextCommit();
    fabric.setLayout(fabric.findByTestID(1, "box"), { x: 0, y: 0, width: 100, height: 40, pageX: 10, pageY: 20 });
    const [box, ...rest] = agent().queryAll("box");
    expect(rest).toEqual([]);
    expect(box).toMatchObject({ name: "RCTView", testID: "box", rect: [10, 20, 100, 40], text: "Hello", removed: false });
    expect(box!.props.opacity).toBe(0.5);
    // Handlers stay in JS: native gets a flag, which the agent passes on as committed.
    expect(typeof box!.props.onLayout).not.toBe("function");
  });

  it("is idle once no check is busy, and names the one that stays busy", async () => {
    let animating = true;
    const remove = addIdleCheck("animations", () => animating);
    try {
      expect(agent().busy()).toEqual(["animations"]);
      expect(await idle(50)).toEqual({ id: 1, ok: false, error: "not idle after 50 ms: animations" });
      animating = false;
      expect(await idle(1000)).toEqual({ id: 1, ok: true });
    } finally {
      remove();
    }
  });

  it("waits for an input to arrive first when asked", async () => {
    const before = agent().inputs();
    const result = idle(1000, before);
    setTimeout(noteInput, 50);
    const started = performance.now();
    expect(await result).toEqual({ id: 1, ok: true });
    expect(performance.now() - started).toBeGreaterThanOrEqual(45);
  });
});
