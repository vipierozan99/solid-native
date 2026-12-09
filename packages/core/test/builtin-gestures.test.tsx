import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installTestUILayer } from "@vipierozan99/solid-native-core/ui/testing";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { DeviceEventEmitter, FakeFabric, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { createScrollGesture, Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View, type KeyboardShouldPersistTaps } from "@vipierozan99/solid-native-core";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import { FakeGestureHandler, State } from "@vipierozan99/solid-native-gestures/testing";

// The built-ins are gestures (docs/gestures.md): each one's handler, as RNGH's own components
// configure theirs, and how they arbitrate.

const ROOT = 41;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let dispose: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  installTestUILayer();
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

describe("ScrollView keyboardShouldPersistTaps", () => {
  // RN's scroll view claims the responder for these; here it watches its touch events, and the
  // presses inside ask it (docs/gestures.md, "Keyboard taps").
  afterEach(() => DeviceEventEmitter.emit("keyboardDidHide", null));

  async function setup(mode?: KeyboardShouldPersistTaps) {
    const presses: string[] = [];
    const touches: string[] = [];
    await mount(() => (
      <ScrollView testID="list" keyboardShouldPersistTaps={mode} onTouchStart={() => touches.push("start")}>
        <TextInput testID="input" />
        <View testID="blank" style={{ height: 40 }} />
        <Pressable testID="row" onPress={() => presses.push("row")}>
          <Text>Row</Text>
        </Pressable>
      </ScrollView>
    ));
    const input = fabric.findByTestID(ROOT, "input");
    fabric.dispatchEvent(input, "topFocus");
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    fabric.commands.length = 0;
    const blurred = () => fabric.commands.some(([tag, name]) => tag === input.tag && name === "blur");
    return { presses, touches, input, blurred, row: fabric.findByTestID(ROOT, "row"), blank: fabric.findByTestID(ROOT, "blank") };
  }

  /** A finger down and up on `node`, with the row's tap played between if `press`. */
  async function tap(node: FakeNode, press?: () => void) {
    fabric.touch(node, "Start", { pageX: 10, pageY: 10 });
    press?.();
    fabric.touch(node, "End", { pageX: 10, pageY: 10 });
    await vi.advanceTimersByTimeAsync(0);
  }

  it("never (default): a tap only hides the keyboard; the press inside fails its tap", async () => {
    const t = await setup();
    const [tag] = gh.tagsOn(t.row);
    await tap(t.row, () => gh.pressIn(t.row));
    expect(gh.manual).toContainEqual([tag, State.FAILED]);
    expect(t.presses).toEqual([]);
    expect(t.blurred()).toBe(true);
    // The app's own touch handler still runs.
    expect(t.touches).toEqual(["start"]);
  });

  it("never: presses normally once the keyboard is down", async () => {
    const t = await setup();
    DeviceEventEmitter.emit("keyboardDidHide", null);
    await tap(t.row, () => gh.press(t.row));
    expect(t.presses).toEqual(["row"]);
    expect(t.blurred()).toBe(false);
  });

  it("handled: a press keeps the keyboard up; a tap elsewhere hides it", async () => {
    const t = await setup("handled");
    await tap(t.row, () => gh.press(t.row));
    expect(t.presses).toEqual(["row"]);
    expect(t.blurred()).toBe(false);
    await tap(t.blank);
    expect(t.blurred()).toBe(true);
  });

  it("always: the keyboard stays, and presses press", async () => {
    const t = await setup("always");
    await tap(t.row, () => gh.press(t.row));
    await tap(t.blank);
    expect(t.presses).toEqual(["row"]);
    expect(t.blurred()).toBe(false);
  });

  it("a drag scrolls, and a tap on the focused input keeps it", async () => {
    const t = await setup();
    fabric.touch(t.blank, "Start", { pageX: 10, pageY: 100 });
    fabric.touch(t.blank, "Move", { pageX: 10, pageY: 60 });
    fabric.touch(t.blank, "End", { pageX: 10, pageY: 60 });
    await vi.advanceTimersByTimeAsync(0);
    await tap(t.input);
    expect(t.blurred()).toBe(false);
  });

  it("never: a switch inside doesn't toggle, as RN's responder takes the touch from it", async () => {
    const changes: boolean[] = [];
    await mount(() => (
      <ScrollView>
        <TextInput testID="input" />
        <Switch testID="toggle" value={false} onValueChange={(value) => changes.push(value)} />
      </ScrollView>
    ));
    const input = fabric.findByTestID(ROOT, "input");
    fabric.dispatchEvent(input, "topFocus");
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    // Its Native gesture fails as it begins: RNGH sends the switch a cancel.
    const [tag] = gh.tagsAround(ROOT, "toggle");
    gh.setState(tag!, State.BEGAN);
    expect(gh.manual).toContainEqual([tag, State.FAILED]);
    // RNGH cancelled the scroll view's touch when the switch's gesture activated: it hides the
    // keyboard as it gives the touch up.
    expect(fabric.commands).toContainEqual([input.tag, "blur", []]);
    // A toggle that got through first is undone, unheard.
    const toggle = fabric.findByTestID(ROOT, "toggle");
    fabric.commands.length = 0;
    fabric.dispatchEvent(toggle, "topChange", { value: true });
    expect(changes).toEqual([]);
    expect(fabric.commands).toEqual([[toggle.tag, "setNativeValue", [false]]]);
  });

  it("keyboardDismissMode on-drag hides the keyboard when a drag starts scrolling (Android: in JS, as RN)", async () => {
    const drags: string[] = [];
    await mount(() => (
      <ScrollView testID="list" keyboardDismissMode="on-drag" onScrollBeginDrag={() => drags.push("drag")}>
        <TextInput testID="input" />
      </ScrollView>
    ));
    const input = fabric.findByTestID(ROOT, "input");
    fabric.dispatchEvent(input, "topFocus");
    fabric.commands.length = 0;
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topScrollBeginDrag");
    expect(fabric.commands).toEqual([[input.tag, "blur", []]]);
    expect(drags).toEqual(["drag"]);
  });

  it("an inner scroll view decides for its taps", async () => {
    await mount(() => (
      <ScrollView keyboardShouldPersistTaps="always">
        <TextInput testID="input" />
        <ScrollView horizontal>
          <View testID="inner" style={{ height: 40 }} />
        </ScrollView>
      </ScrollView>
    ));
    const input = fabric.findByTestID(ROOT, "input");
    fabric.dispatchEvent(input, "topFocus");
    DeviceEventEmitter.emit("keyboardDidShow", { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 } });
    await tap(fabric.findByTestID(ROOT, "inner"));
    expect(fabric.commands).toContainEqual([input.tag, "blur", []]);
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
