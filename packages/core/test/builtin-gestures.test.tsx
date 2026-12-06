import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@solid-native/renderer";
import { FakeFabric, type FakeNode } from "@solid-native/renderer/testing";
import { createScrollGesture, Pressable, RefreshControl, ScrollView, Switch, Text, View } from "@solid-native/core";
import { createPanGesture, GestureDetector } from "@solid-native/gestures";
import { FakeGestureHandler, State } from "@solid-native/gestures/testing";

// The built-ins are gestures (docs/gestures.md): each one's handler, as RNGH's own components
// configure theirs, and how they arbitrate.

const ROOT = 41;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let dispose: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await vi.advanceTimersByTimeAsync(0);
}

const byView = (viewName: string): FakeNode[] => fabric.findAll(ROOT, (n) => n.viewName === viewName);
const detectorAround = (node: FakeNode): FakeNode => byView("RNGestureHandlerDetector").find((d) => d.children.includes(node))!;

describe("ScrollView", () => {
  it("is a Native gesture nothing interrupts once it scrolls", async () => {
    await mount(() => (
      <ScrollView testID="list">
        <Text>Row</Text>
      </ScrollView>
    ));
    const [tag] = gh.tagsAround(ROOT, "list");
    expect(gh.handler(tag!)).toMatchObject({
      name: "NativeViewGestureHandler",
      config: { disallowInterruption: true, shouldCancelWhenOutside: false },
    });
  });

  it("takes a gesture of yours, so others can refer to it", async () => {
    let pan!: ReturnType<typeof createPanGesture>;
    await mount(() => {
      const gesture = createScrollGesture();
      pan = createPanGesture({ activeOffsetX: [-10, 10], simultaneousWith: gesture });
      return (
        <ScrollView testID="list" gesture={gesture}>
          <GestureDetector gesture={pan}>
            <View testID="row" />
          </GestureDetector>
        </ScrollView>
      );
    });
    const [tag] = gh.tagsAround(ROOT, "list");
    expect(gh.handler(pan).relations?.simultaneousHandlers).toEqual([tag]);
  });

  it("on Android, wraps the refresh layout: the pull is a gesture the scroll waits on", async () => {
    await mount(() => (
      <ScrollView testID="list" refreshControl={<RefreshControl refreshing={false} onRefresh={() => {}} />}>
        <Text>Row</Text>
      </ScrollView>
    ));
    const [layout] = byView("AndroidSwipeRefreshLayout");
    const detector = detectorAround(layout!);
    const [scrollTag] = detector.props.handlerTags as number[];
    const [pull] = detector.props.virtualChildren as { viewTag: number; handlerTags: number[] }[];
    expect(pull!.viewTag).toBe(layout!.tag);
    const pullTag = pull!.handlerTags[0]!;
    expect(gh.handler(pullTag)).toMatchObject({ name: "NativeViewGestureHandler", config: { disallowInterruption: true } });
    // The pull blocks the scroll (native makes the scroll wait for it to fail).
    expect(gh.handler(pullTag).relations?.blocksHandlers).toEqual([scrollTag]);
  });

  it("cancels a press inside when it scrolls", async () => {
    const log: string[] = [];
    await mount(() => (
      <ScrollView testID="list">
        <Pressable testID="row" onPressIn={() => log.push("in")} onPress={() => log.push("press")} onPressOut={() => log.push("out")} />
      </ScrollView>
    ));
    const row = fabric.findByTestID(ROOT, "row");
    gh.pressIn(row);
    // RNGH: the scroll activates, so the row's tap is cancelled.
    gh.setState(gh.tagsAround(ROOT, "list")[0]!, State.ACTIVE);
    gh.setState(gh.tagsOn(row)[0]!, State.CANCELLED);
    await vi.advanceTimersByTimeAsync(200);
    expect(log).toEqual(["in", "out"]);
  });
});

describe("Text", () => {
  // A pressable text's tap is a virtual child of the window's gesture host (the surface
  // wrapper's detector), attached to its node: no detector of its own, outer text or span.
  const host = () => fabric.surface(ROOT)![0]!.children[0]!;
  const virtualChildren = () => host().props.virtualChildren as { viewTag: number; handlerTags: number[] }[];

  it("presses: the outer text's tap is the gesture host's virtual child, on the text", async () => {
    const presses: string[] = [];
    await mount(() => (
      <Text testID="para" onPress={() => presses.push("para")}>
        Hello
      </Text>
    ));
    const para = fabric.findByTestID(ROOT, "para");
    expect(host().viewName).toBe("RNGestureHandlerDetector");
    expect(virtualChildren().map((child) => child.viewTag)).toEqual([para.tag]);
    gh.press(para);
    expect(presses).toEqual(["para"]);
  });

  it("presses a span, and only the span: RNGH hit-tests spans natively", async () => {
    const presses: string[] = [];
    const [linked, setLinked] = createSignal(true);
    await mount(() => (
      <Text testID="para">
        Read the{" "}
        {linked() ? (
          <Text testID="link" onPress={() => presses.push("link")}>
            terms
          </Text>
        ) : (
          "terms"
        )}
      </Text>
    ));
    const link = fabric.findByTestID(ROOT, "link");
    expect(link.viewName).toBe("RCTVirtualText");
    const [span] = virtualChildren();
    expect(span!.viewTag).toBe(link.tag);
    gh.tap(span!.handlerTags[0]!);
    expect(presses).toEqual(["link"]);

    // The span is gone, and its gesture with it.
    setLinked(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(virtualChildren()).toEqual([]);
    expect(fabric.findByTestID(ROOT, "para").viewName).toBe("RCTText");
  });

  it("is a bare text node when nothing in it presses", async () => {
    await mount(() => <Text testID="plain">Just text</Text>);
    expect(fabric.root(ROOT)!.map((n) => n.viewName)).toEqual(["RCTText"]);
    expect(virtualChildren()).toEqual([]);
  });
});

describe("Switch", () => {
  it("is a Native gesture that activates on touch, so a scroll around doesn't take its drag", async () => {
    await mount(() => (
      <View>
        <Switch testID="toggle" value={false} />
      </View>
    ));
    const [tag] = gh.tagsAround(ROOT, "toggle");
    expect(gh.handler(tag!)).toMatchObject({
      name: "NativeViewGestureHandler",
      config: { shouldActivateOnStart: true, disallowInterruption: true },
    });
  });
});
