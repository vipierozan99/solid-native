import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { View } from "@solid-native/core";

const ROOT = 11;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;
let log: string[];

beforeEach(() => {
  fabric = new FakeFabric().install();
  log = [];
});

afterEach(() => {
  // End any gesture a test left open so the responder doesn't leak into the next test.
  if (fabric.root(ROOT)?.length) fabric.touch(fabric.root(ROOT)![0]!, "Cancel");
  dispose?.();
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

/** Responder handlers that log `<name>:<handler>`. */
function logged(name: string, overrides: Record<string, unknown> = {}) {
  const handlers: Record<string, unknown> = {};
  for (const h of ["onResponderGrant", "onResponderMove", "onResponderRelease", "onResponderTerminate", "onResponderReject"]) {
    handlers[h] = () => log.push(`${name}:${h.slice("onResponder".length).toLowerCase()}`);
  }
  return { ...handlers, ...overrides };
}

const node = (testID: string) => fabric.findByTestID(ROOT, testID);

describe("responder system", () => {
  it("grants the deepest node that wants the touch, then releases it when the touch ends", async () => {
    await mount(() => (
      <View testID="outer" {...logged("outer", { onStartShouldSetResponder: () => true })}>
        <View testID="inner" {...logged("inner", { onStartShouldSetResponder: () => true })} />
      </View>
    ));

    fabric.touch(node("inner"), "Start");
    fabric.touch(node("inner"), "Move");
    fabric.touch(node("inner"), "End");

    expect(log).toEqual(["inner:grant", "inner:move", "inner:release"]);
    const tag = node("inner").tag;
    expect(fabric.jsResponderCalls).toEqual([
      [tag, true, false],
      [tag, false, false],
    ]);
  });

  it("lets an ancestor claim the touch first in the capture phase", async () => {
    await mount(() => (
      <View testID="outer" {...logged("outer", { onStartShouldSetResponderCapture: () => true })}>
        <View testID="inner" {...logged("inner", { onStartShouldSetResponder: () => true })} />
      </View>
    ));

    fabric.touch(node("inner"), "Start");
    expect(log).toEqual(["outer:grant"]);
  });

  it("hands the touch to an ancestor that claims it on move, unless the responder refuses", async () => {
    let refuse = false;
    await mount(() => (
      <View testID="outer" {...logged("outer", { onMoveShouldSetResponder: () => true })}>
        <View
          testID="inner"
          {...logged("inner", { onStartShouldSetResponder: () => true, onResponderTerminationRequest: () => !refuse })}
        />
      </View>
    ));

    refuse = true;
    fabric.touch(node("inner"), "Start");
    fabric.touch(node("inner"), "Move");
    expect(log).toEqual(["inner:grant", "outer:reject", "inner:move"]);

    log = [];
    refuse = false;
    fabric.touch(node("inner"), "Move");
    fabric.touch(node("inner"), "End");
    expect(log).toEqual(["inner:terminate", "outer:grant", "outer:move", "outer:release"]);
  });

  it("terminates the responder when native cancels the touch", async () => {
    await mount(() => <View testID="box" {...logged("box", { onStartShouldSetResponder: () => true })} />);

    fabric.touch(node("box"), "Start");
    fabric.touch(node("box"), "Cancel");
    expect(log).toEqual(["box:grant", "box:terminate"]);
  });

  it("asks native to block its own responders when the grant handler returns true", async () => {
    await mount(() => <View testID="box" onStartShouldSetResponder={() => true} onResponderGrant={() => true} />);

    fabric.touch(node("box"), "Start");
    expect(fabric.jsResponderCalls).toEqual([[node("box").tag, true, true]]);
  });
});
