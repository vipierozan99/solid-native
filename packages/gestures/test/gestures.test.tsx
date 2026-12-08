import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal, For } from "solid-js";
import { createElement, render, spread, type JSX } from "@vipierozan99/solid-native-renderer";
import { FakeFabric } from "@vipierozan99/solid-native-renderer/testing";
import {
  createLongPressGesture,
  createNativeGesture,
  createPanGesture,
  createPinchGesture,
  createTapGesture,
  exclusive,
  GestureDetector,
  GestureStateManager,
  InterceptingGestureDetector,
  simultaneous,
  State,
  TouchEventType,
  VirtualGestureDetector,
  type PanGesture,
} from "@vipierozan99/solid-native-gestures";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 31;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

/** A view host, as core's `View` (gestures doesn't depend on core). */
function View(props: { testID?: string; children?: JSX.Element }): JSX.Element {
  const node = createElement("RCTView");
  spread(node, props);
  return node as unknown as JSX.Element;
}

/** A text host, as core's `Text`. */
function Text(props: { testID?: string; children?: JSX.Element }): JSX.Element {
  const node = createElement("RCTText");
  spread(node, props);
  return node as unknown as JSX.Element;
}

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await new Promise((resolve) => setTimeout(resolve, 0));
}


describe("gestures", () => {
  it("creates the handler with its native config, and drops it with its owner", async () => {
    let pan!: PanGesture;
    await mount(() => {
      pan = createPanGesture({ minDistance: 5, activeOffsetX: [-10, 10], failOffsetY: 20, hitSlop: { horizontal: 4 }, onUpdate: () => {} });
      return (
        <GestureDetector gesture={pan}>
          <View testID="box" />
        </GestureDetector>
      );
    });

    const handler = gh.handler(pan);
    expect(handler.name).toBe("PanGestureHandler");
    expect(handler.config).toEqual({
      dispatchesReanimatedEvents: false,
      needsPointerData: false,
      minDist: 5,
      activeOffsetXStart: -10,
      activeOffsetXEnd: 10,
      failOffsetYEnd: 20,
      hitSlop: [4, null, 4, null, null, null],
    });
    // The detector names the handler and the module, and takes no space.
    const detector = gh.detectorOf(pan.handlerTag);
    expect(detector.props).toMatchObject({ handlerTags: [pan.handlerTag], moduleId: 7, virtualChildren: [], display: "contents", pointerEvents: "box-none" });
    expect(detector.children.map((child) => child.props.testID)).toEqual(["box"]);

    dispose!();
    dispose = undefined;
    await Promise.resolve();
    expect(gh.handlers.get(pan.handlerTag)!.dropped).toBe(true);
  });

  it("sends a changed config when a reactive option changes", async () => {
    const [enabled, setEnabled] = createSignal(true);
    let tap!: ReturnType<typeof createTapGesture>;
    await mount(() => {
      tap = createTapGesture({
        get enabled() {
          return enabled();
        },
        numberOfTaps: 2,
        maxDuration: 300,
      });
      return (
        <GestureDetector gesture={tap}>
          <View />
        </GestureDetector>
      );
    });
    expect(gh.handler(tap).config).toMatchObject({ enabled: true, numberOfTaps: 2, maxDurationMs: 300 });
    setEnabled(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(gh.handler(tap).config).toMatchObject({ enabled: false });
  });

  it("runs the callbacks through a gesture's states, with change fields", async () => {
    const log: unknown[] = [];
    let pan!: PanGesture;
    await mount(() => {
      pan = createPanGesture({
        onBegin: (e) => log.push(["begin", e.x]),
        onActivate: (e) => log.push(["activate", e.changeX]),
        onUpdate: (e) => log.push(["update", e.translationX, e.changeX]),
        onDeactivate: (e) => log.push(["deactivate", e.canceled, e.velocityX]),
        onFinalize: (e) => log.push(["finalize", e.canceled]),
      });
      return (
        <GestureDetector gesture={pan}>
          <View />
        </GestureDetector>
      );
    });

    gh.setState(pan, State.BEGAN, { x: 3 });
    gh.setState(pan, State.ACTIVE, { translationX: 12 });
    gh.update(pan, { translationX: 12 });
    gh.update(pan, { translationX: 20 });
    gh.setState(pan, State.END, { translationX: 20, velocityX: 300 });
    expect(log).toEqual([
      ["begin", 3],
      ["activate", 0],
      ["update", 12, 12],
      ["update", 20, 8],
      ["deactivate", false, 300],
      ["finalize", false],
    ]);

    // Cancelled before activating: only finalize, canceled.
    log.length = 0;
    gh.setState(pan, State.BEGAN);
    gh.setState(pan, State.CANCELLED);
    expect(log).toEqual([
      ["begin", 0],
      ["finalize", true],
    ]);
  });

  it("asks for pointer data and delivers touches when it has touch callbacks", async () => {
    const touches: unknown[] = [];
    let longPress!: ReturnType<typeof createLongPressGesture>;
    await mount(() => {
      longPress = createLongPressGesture({
        minDuration: 800,
        maxDistance: 30,
        onTouchesDown: (e) => touches.push(["down", e.allTouches[0]!.x]),
        onTouchesUp: (e) => touches.push(["up", e.numberOfTouches]),
      });
      return (
        <GestureDetector gesture={longPress}>
          <View />
        </GestureDetector>
      );
    });
    expect(gh.handler(longPress).config).toMatchObject({ needsPointerData: true, minDurationMs: 800, maxDist: 30 });
    gh.touches(longPress, TouchEventType.TOUCHES_DOWN, [{ x: 5 }]);
    gh.touches(longPress, TouchEventType.TOUCHES_UP, [{ x: 5 }]);
    expect(touches).toEqual([
      ["down", 5],
      ["up", 0],
    ]);
  });

  it("reads JS callbacks when the event comes", async () => {
    const [name, setName] = createSignal("a");
    const log: string[] = [];
    const props = {
      get onActivate() {
        const current = name();
        return () => log.push(current);
      },
    };
    let tap!: ReturnType<typeof createTapGesture>;
    await mount(() => {
      tap = createTapGesture(props);
      return (
        <GestureDetector gesture={tap}>
          <View />
        </GestureDetector>
      );
    });
    gh.tap(tap);
    setName("b");
    gh.tap(tap);
    expect(log).toEqual(["a", "b"]);
  });

  it("configures relations from config and composition", async () => {
    let single!: ReturnType<typeof createTapGesture>;
    let double!: ReturnType<typeof createTapGesture>;
    let pinch!: ReturnType<typeof createPinchGesture>;
    let pan!: PanGesture;
    let scroll!: ReturnType<typeof createNativeGesture>;
    await mount(() => {
      scroll = createNativeGesture({ disallowInterruption: true });
      single = createTapGesture();
      double = createTapGesture({ numberOfTaps: 2 });
      pinch = createPinchGesture();
      pan = createPanGesture({ simultaneousWith: scroll, requireToFail: [single] });
      return (
        <>
          <GestureDetector gesture={scroll}>
            <View />
          </GestureDetector>
          <GestureDetector gesture={exclusive(double, single, simultaneous(pinch, pan))}>
            <View />
          </GestureDetector>
        </>
      );
    });
    // Exclusive: each waits for the ones before it. Simultaneous: its members run together.
    expect(gh.handler(double).relations).toEqual({ simultaneousHandlers: [], waitFor: [], blocksHandlers: [] });
    expect(gh.handler(single).relations).toEqual({ simultaneousHandlers: [], waitFor: [double.handlerTag], blocksHandlers: [] });
    expect(gh.handler(pinch).relations).toEqual({
      simultaneousHandlers: [pan.handlerTag],
      waitFor: [double.handlerTag, single.handlerTag],
      blocksHandlers: [],
    });
    expect(gh.handler(pan).relations).toEqual({
      simultaneousHandlers: [scroll.handlerTag, pinch.handlerTag],
      waitFor: [single.handlerTag, double.handlerTag, single.handlerTag],
      blocksHandlers: [],
    });
    expect(gh.detectorOf(pan.handlerTag).props.handlerTags).toEqual([double.handlerTag, single.handlerTag, pinch.handlerTag, pan.handlerTag]);
  });

  it("routes a composed detector's events to each gesture", async () => {
    const log: string[] = [];
    let tap!: ReturnType<typeof createTapGesture>;
    let pan!: PanGesture;
    await mount(() => {
      tap = createTapGesture({ onActivate: () => log.push("tap") });
      pan = createPanGesture({ onActivate: () => log.push("pan") });
      return (
        <GestureDetector gesture={exclusive(tap, pan)}>
          <View />
        </GestureDetector>
      );
    });
    gh.tap(tap);
    gh.setState(pan, State.BEGAN);
    gh.setState(pan, State.ACTIVE);
    expect(log).toEqual(["tap", "pan"]);
  });

  it("rejects callbacks that mix worklets and JS functions", () => {
    const worklet = Object.assign(() => {}, { __workletHash: 1 });
    expect(() => createTapGesture({ onBegin: worklet, onActivate: () => {} })).toThrow(/all be worklets/);
  });

  it("sends worklet gestures' events to the UI runtime", async () => {
    const worklet = Object.assign(() => {}, { __workletHash: 1 });
    let pan!: PanGesture;
    await mount(() => {
      pan = createPanGesture({ onUpdate: worklet });
      return (
        <GestureDetector gesture={pan}>
          <View />
        </GestureDetector>
      );
    });
    expect(gh.handler(pan).config.dispatchesReanimatedEvents).toBe(true);
    // No @vipierozan99/solid-native-animated in this test: the UI event props go to the node as they are.
    const props = gh.detectorOf(pan.handlerTag).props;
    expect(typeof props.onGestureHandlerReanimatedEventUI).not.toBe("undefined");
  });

  it("hosts nested spans' gestures as virtual children", async () => {
    const log: string[] = [];
    let link!: ReturnType<typeof createTapGesture>;
    await mount(() => {
      link = createTapGesture({ onActivate: () => log.push("link") });
      return (
        <InterceptingGestureDetector>
          <Text>
            {"Read the "}
            <VirtualGestureDetector gesture={link}>
              <Text testID="link">terms</Text>
            </VirtualGestureDetector>
          </Text>
        </InterceptingGestureDetector>
      );
    });
    const span = fabric.findByTestID(ROOT, "link");
    const detector = gh.detectorOf(link.handlerTag);
    expect(detector.props.handlerTags).toEqual([]);
    expect(detector.props.virtualChildren).toEqual([{ viewTag: span.tag, handlerTags: [link.handlerTag] }]);
    gh.tap(link);
    expect(log).toEqual(["link"]);
  });

  it("sends relations only for handlers whose relations changed", async () => {
    const calls = vi.spyOn(gh, "configureRelations");
    const [count, setCount] = createSignal(1);
    await mount(() => (
      <InterceptingGestureDetector>
        <Text>
          <For each={Array.from({ length: count() }, (_, i) => i)}>
            {() => (
              <VirtualGestureDetector gesture={createTapGesture()}>
                <Text>link</Text>
              </VirtualGestureDetector>
            )}
          </For>
        </Text>
      </InterceptingGestureDetector>
    ));
    expect(calls).toHaveBeenCalledTimes(1);
    setCount(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    setCount(3);
    await new Promise((resolve) => setTimeout(resolve, 0));
    // One per new span, not every span again on each mount.
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it("warns once about a gesture made with no owner, whose handler is never dropped", async () => {
    allowDiagnostics("NO_OWNER_EFFECT", "SN_NO_OWNER");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    try {
      createTapGesture();
      createTapGesture();
      // Solid warns about the config effect too; ours says what leaks.
      const ours = warn.mock.calls.filter((call) => String(call[0]).startsWith("[SN_NO_OWNER]"));
      expect(ours).toHaveLength(1);
      expect(String(ours[0]![0])).toContain("no owner");
    } finally {
      delete (globalThis as { __DEV__?: boolean }).__DEV__;
      warn.mockRestore();
    }
  });

  it("drives manual activation through RNGH's state binding", () => {
    GestureStateManager.activate(4);
    GestureStateManager.fail(5);
    GestureStateManager.deactivate(6);
    expect(gh.manual).toEqual([
      [4, State.ACTIVE],
      [5, State.FAILED],
      [6, State.END],
    ]);
  });

  it("batches a task's module calls into one flush", async () => {
    const before = gh.flushes;
    await mount(() => {
      const a = createTapGesture();
      const b = createPanGesture();
      return (
        <GestureDetector gesture={simultaneous(a, b)}>
          <View />
        </GestureDetector>
      );
    });
    expect(gh.flushes - before).toBe(1);
  });

  it("warns about options a kind doesn't have", async () => {
    allowDiagnostics("SN_UNKNOWN_GESTURE_OPTION");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (globalThis as { __DEV__?: boolean }).__DEV__ = true;
    await mount(() => {
      const tap = createTapGesture({ minDistance: 3 } as never);
      return (
        <GestureDetector gesture={tap}>
          <View />
        </GestureDetector>
      );
    });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/minDistance isn't a TapGestureHandler option/));
    warn.mockRestore();
    delete (globalThis as { __DEV__?: boolean }).__DEV__;
  });
});
