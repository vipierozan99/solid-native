import { createSignal, For, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { SharedTransitionBoundary, SharedTransitionScopeContext, Text, View } from "@vipierozan99/solid-native-core";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { Easing } from "../src/animations";
import { createUIValue } from "../src/core";
import { installTestUIThread, type TestUIThread } from "../src/testing";
import {
  createTransition,
  FadeIn,
  FadeOut,
  Keyframe,
  LinearTransition,
  SharedTransition,
  SlideInLeft,
  ZoomIn,
} from "../src/transitions";

const ROOT = 11;
let fabric: FakeFabric;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUIThread();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

/** Lets Solid run the effects of a signal write (before any commit). */
const flushed = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

/** Lets the graph's microtask flush run, then its notification to JS (a later task, like scheduleOnRN). */
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** The last props the UI thread applied to `tag`, merged over the batches. */
function uiProps(tag: number): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const batch of ui.applied) for (const update of batch.updates) if (update.tag === tag) Object.assign(props, update.props);
  return props;
}

describe("layout", () => {
  it("gives native the config in the node's first commit, and keeps a native view", async () => {
    const order: string[] = [];
    const complete = fabric.completeRoot.bind(fabric);
    fabric.completeRoot = (...args) => (order.push("complete"), complete(...args));
    const set = ui.transitions.set.bind(ui.transitions);
    ui.transitions.set = (...args) => (order.push("config"), set(...args));
    await mount(() => <View testID="box" layout={LinearTransition.springify({ damping: 20 }).delay(50)} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(box.props.collapsable).toBe(false);
    expect(ui.transitions.get(box.tag)).toEqual({ type: "spring", duration: 300, damping: 20, delay: 50 });
    expect(box.props.layout).toBeUndefined();
    // After the node's createNode, before the commit it's for.
    expect(order).toEqual(["config", "complete"]);
  });

  it("clears the prop when the transition goes, and sends none for a node that never had one", async () => {
    const [on, setOn] = createSignal(true);
    await mount(() => (
      <View>
        <View testID="box" layout={on() ? LinearTransition : undefined} />
        <View testID="plain" layout={undefined} />
      </View>
    ));
    const box = fabric.findByTestID(ROOT, "box");
    setOn(false);
    await flushed();
    expect(ui.transitions.get(box.tag)).toBeNull();
    expect(ui.transitions.has(fabric.findByTestID(ROOT, "plain").tag)).toBe(false);
    expect("solidLayoutTransition" in box.props).toBe(false);
  });

  it("configures a node that gets its transition after it's built, and any component", async () => {
    const [on, setOn] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="late" layout={on() ? LinearTransition : undefined} />
        <Text testID="label" layout={LinearTransition}>
          hi
        </Text>
      </View>
    ));
    expect(ui.transitions.get(fabric.findByTestID(ROOT, "label").tag)).toEqual({ type: "timing", duration: 300 });
    setOn(true);
    await flushed();
    expect(ui.transitions.get(fabric.findByTestID(ROOT, "late").tag)).toEqual({ type: "timing", duration: 300 });
  });

  it("describes easings for native, and refuses custom ones", () => {
    expect(LinearTransition.easing(Easing.out(Easing.bezier(0.2, 0, 0, 1))).config.easing).toEqual(["out", ["bezier", 0.2, 0, 0, 1]]);
    expect(LinearTransition.duration(500).position().config).toEqual({ type: "timing", duration: 500, mode: "position" });
    expect(LinearTransition.springify().reflow().config).toEqual({ type: "spring", duration: 300, mode: "reflow" });
    expect(() => LinearTransition.easing((t) => t)).toThrow(/custom worklet/);
  });

  it("changes the config of a committed node at once", async () => {
    const [slow, setSlow] = createSignal(false);
    await mount(() => <View testID="box" layout={slow() ? LinearTransition.duration(900) : LinearTransition} />);
    const box = fabric.findByTestID(ROOT, "box");
    setSlow(true);
    await flushed();
    expect(ui.transitions.get(box.tag)).toEqual({ type: "timing", duration: 900 });
  });
});

describe("overlay", () => {
  it("adds one overlay per surface, last and touch-transparent, and registers it with the commit that makes it", async () => {
    await mount(() => (
      <View>
        <View testID="a" layout={LinearTransition} />
        <View testID="b" sharedTransitionTag="x" />
      </View>
    ));
    const roots = fabric.root(ROOT)!;
    expect(roots).toHaveLength(2);
    const overlay = roots[1]!;
    expect(overlay.props).toMatchObject({ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, pointerEvents: "none", collapsable: false });
    expect(overlay.props.nativeID).toBe("__solidTransitionOverlay");
  });

  it("makes none for a layout transition that turns it off", async () => {
    await mount(() => <View layout={LinearTransition.overlay(false)} />);
    expect(fabric.root(ROOT)).toHaveLength(1);
    expect(LinearTransition.overlay(false).config).toEqual({ type: "timing", duration: 300, overlay: false });
  });

  it("asks native to crossfade a shared flight", () => {
    expect(LinearTransition.duration(350).crossfade().config).toEqual({ type: "timing", duration: 350, crossfade: true });
    expect(LinearTransition.crossfade().crossfade(false).config.crossfade).toBe(false);
  });
});

describe("progress", () => {
  it("drives native with the UI value and names it in the node's config", async () => {
    let p!: ReturnType<typeof createUIValue<number>>;
    await mount(() => {
      p = createUIValue(0.25);
      return <View testID="box" layout={LinearTransition.easing(Easing.linear).progress(p)} />;
    });
    const box = fabric.findByTestID(ROOT, "box");
    const config = ui.transitions.get(box.tag)!;
    const id = (config as { progress: number }).progress;
    expect(config).toMatchObject({ type: "timing", progress: expect.any(Number) });
    expect(ui.progress).toEqual([[id, 0.25]]);

    ui.run(() => p.set(0.5));
    await settle();
    expect(ui.progress.at(-1)).toEqual([id, 0.5]);
  });

  it("runs an entering from the UI value and ends at 1", async () => {
    const calls: boolean[] = [];
    let p!: ReturnType<typeof createUIValue<number>>;
    await mount(() => {
      p = createUIValue(0);
      return <View testID="box" entering={FadeIn.progress(p).withCallback((finished) => calls.push(finished))} />;
    });
    const box = fabric.findByTestID(ROOT, "box");
    expect(uiProps(box.tag)).toMatchObject({ opacity: 0 });
    ui.run(() => p.set(0.5));
    await settle();
    expect(uiProps(box.tag).opacity).toBe(0.5);
    expect(calls).toEqual([]);
    ui.run(() => p.set(1));
    await settle();
    expect(calls).toEqual([true]);
  });
});

describe("entering", () => {
  it("mounts the node at the start values and animates to its own, then hands its style back", async () => {
    await mount(() => <View testID="box" style={{ opacity: 0.8, width: 10 }} entering={FadeIn.duration(100)} />);
    const box = fabric.findByTestID(ROOT, "box");
    // Bound right after the first commit, in the same rendering update: it lands in the same frame.
    expect(uiProps(box.tag)).toMatchObject({ opacity: 0 });

    ui.frames();
    await settle();
    await nextCommit();
    await settle();
    // Back to the node's own opacity, through the UI thread (the key stays UI-owned).
    expect(uiProps(box.tag).opacity).toBe(0.8);
    expect(fabric.findByTestID(ROOT, "box").props.width).toBe(10);
  });

  it("resets keys the node doesn't set to explicit defaults, not null", async () => {
    // The backend's registry can drop a null merged into its pending map (graph.ts, RESET_VALUES).
    await mount(() => <View testID="box" entering={FadeIn.duration(100)} />);
    const box = fabric.findByTestID(ROOT, "box");
    ui.frames();
    await settle();
    await nextCommit();
    await settle();
    expect(uiProps(box.tag).opacity).toBe(1);
  });

  it("puts its transforms before the node's own", async () => {
    await mount(() => <View testID="box" style={{ transform: [{ rotate: "10deg" }] }} entering={ZoomIn} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(uiProps(box.tag).transform).toEqual([{ scale: 0 }, { rotate: "10deg" }]);
  });

  it("slides from off the window and calls back when done", async () => {
    const calls: boolean[] = [];
    await mount(() => <View testID="box" entering={SlideInLeft.duration(50).withCallback((finished) => calls.push(finished))} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(uiProps(box.tag).transform).toEqual([{ translateX: -400 }]);
    ui.frames();
    await settle();
    expect(calls).toEqual([true]);
  });

  it("runs once per node, for nodes Solid inserts later too", async () => {
    let runs = 0;
    const counted = createTransition(() => {
      runs++;
      return { opacity: [0, 1] };
    });
    const [items, setItems] = createSignal(["a"]);
    await mount(() => (
      <View>
        <For each={items()}>{(item) => <View testID={item} entering={counted} />}</For>
      </View>
    ));
    setItems(["b", "a"]);
    await nextCommit();
    expect(runs).toBe(2);
    expect(uiProps(fabric.findByTestID(ROOT, "b").tag)).toMatchObject({ opacity: 0 });
  });
});

describe("keyframes", () => {
  const angle = (v: unknown) => parseFloat(String(v));

  it("moves each key through its keyframes, with each segment's easing", async () => {
    const fade = new Keyframe({
      0: { opacity: 0, transform: [{ rotate: "-90deg" }, { scale: 0.5 }] },
      50: { opacity: 1, easing: Easing.linear },
      to: { transform: [{ rotate: "0deg" }, { scale: 1 }], easing: Easing.in(Easing.quad) },
    }).duration(100);
    await mount(() => <View testID="box" entering={fade} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(uiProps(box.tag)).toMatchObject({ opacity: 0, transform: [{ rotate: "-90deg" }, { scale: 0.5 }] });

    ui.frame(); // starts the timing
    ui.frame(25);
    let props = uiProps(box.tag);
    expect(props.opacity).toBeCloseTo(0.5);
    // 25% through rotate's one segment, eased in: 0.0625 of the way.
    expect(angle((props.transform as Record<string, unknown>[])[0]!.rotate)).toBeCloseTo(-90 + 90 * 0.0625);
    ui.frame(50);
    props = uiProps(box.tag);
    expect(props.opacity).toBe(1); // held after its last keyframe
    expect((props.transform as Record<string, unknown>[])[1]!.scale).toBeCloseTo(0.5 + 0.5 * 0.5625);
  });

  it("starts a key missing at 0 from the node's own value, and mixes colors", async () => {
    const pulse = new Keyframe({ 50: { opacity: 0.2, backgroundColor: "#0000ff" }, 100: { opacity: 0.6 } }).duration(100);
    await mount(() => <View testID="box" style={{ opacity: 0.6, backgroundColor: "#ff0000" }} entering={pulse} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(uiProps(box.tag).opacity).toBe(0.6);
    ui.frame();
    ui.frame(25);
    expect(uiProps(box.tag).opacity).toBeCloseTo(0.4);
    expect(uiProps(box.tag).backgroundColor).toBe(0xff800080 | 0); // halfway red → blue, as native gets it
  });

  it("calls back when done, and refuses values it can't animate", async () => {
    const calls: boolean[] = [];
    await mount(() => <View testID="box" entering={new Keyframe({ from: { opacity: 0 }, to: { opacity: 1 } }).duration(50).withCallback((f) => calls.push(f))} />);
    ui.frames();
    await settle();
    expect(calls).toEqual([true]);
    expect(() => new Keyframe({ 0: { opacity: "lots" } })).toThrow(/number, an angle/);
    expect(() => new Keyframe({ 120: { opacity: 1 } })).toThrow(/0 to 100/);
    expect(() => new Keyframe({ 0: { rotate: 0 }, 100: { rotate: "90deg" } })).toThrow(/mixes/);
  });
});

describe("exiting", () => {
  it("keeps the node until its builder's animation ends", async () => {
    const [shown, setShown] = createSignal(true);
    await mount(() => (
      <View testID="list">
        <Show when={shown()}>
          <View testID="box" style={{ height: 40, opacity: 0.5 }} exiting={FadeOut.duration(100)} />
        </Show>
      </View>
    ));
    const box = fabric.findByTestID(ROOT, "box");
    fabric.setLayout(box, { x: 0, y: 0, width: 300, height: 40, pageX: 0, pageY: 0 });

    setShown(false);
    await nextCommit();
    await settle();
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "list").children.map((c) => c.props.testID)).toEqual(["box"]);
    expect(uiProps(box.tag)).toMatchObject({ opacity: 0.5 });

    ui.frames();
    await settle();
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "list").children).toEqual([]);
  });
});

describe("sharedTransitionTag", () => {
  it("flies a node mounted in the same commit from where its counterpart was", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <Show when={!detail()}>
          <View testID="thumb" sharedTransitionTag="photo" />
        </Show>
        <Show when={detail()}>
          <View testID="hero" sharedTransitionTag="photo" sharedTransitionStyle={LinearTransition.duration(500)} />
        </Show>
      </View>
    ));
    const thumb = fabric.findByTestID(ROOT, "thumb");
    expect(thumb.props.collapsable).toBe(false);
    fabric.setLayout(thumb, { x: 10, y: 20, width: 50, height: 50, pageX: 10, pageY: 120 });

    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    expect(ui.sharedStarts).toEqual([[hero.tag, { x: 10, y: 120, width: 50, height: 50, config: { type: "timing", duration: 500 } }]]);
  });

  it("flies from a counterpart that stays, and back to it when the new one goes", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="thumb" sharedTransitionTag="photo" />
        <Show when={detail()}>
          <View testID="hero" sharedTransitionTag="photo" />
        </Show>
      </View>
    ));
    const thumb = fabric.findByTestID(ROOT, "thumb");
    fabric.setLayout(thumb, { x: 0, y: 0, width: 50, height: 50, pageX: 5, pageY: 6 });
    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    expect(ui.sharedStarts).toEqual([[hero.tag, { x: 5, y: 6, width: 50, height: 50, config: SharedTransition.config }]]);

    fabric.setLayout(hero, { x: 0, y: 0, width: 400, height: 300, pageX: 0, pageY: 60 });
    setDetail(false);
    await nextCommit();
    expect(ui.sharedStarts[1]).toEqual([thumb.tag, { x: 0, y: 60, width: 400, height: 300, config: SharedTransition.config }]);
  });

  it("hides the view it flies from until native reports the flight's end", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="thumb" sharedTransitionTag="photo" />
        <Show when={detail()}>
          <View testID="hero" sharedTransitionTag="photo" />
        </Show>
      </View>
    ));
    const thumb = fabric.findByTestID(ROOT, "thumb");
    fabric.setLayout(thumb, { x: 0, y: 0, width: 50, height: 50, pageX: 5, pageY: 6 });
    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    // In the commit that starts the flight: only the flying view shows.
    expect(fabric.findByTestID(ROOT, "thumb").props.opacity).toBe(0);

    ui.endShared(hero.tag);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "thumb").props.opacity ?? 1).toBe(1);
  });

  it("tells native the view each flight flies from, for the morph", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="thumb" sharedTransitionTag="photo" />
        <Show when={detail()}>
          <View testID="hero" sharedTransitionTag="photo" />
        </Show>
      </View>
    ));
    const thumb = fabric.findByTestID(ROOT, "thumb");
    fabric.setLayout(thumb, { x: 0, y: 0, width: 50, height: 50, pageX: 5, pageY: 6 });
    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    expect(ui.sharedSources.get(hero.tag)).toBe(thumb.tag);
    // Going back: the thumb flies from the hero.
    fabric.setLayout(hero, { x: 0, y: 0, width: 400, height: 300, pageX: 0, pageY: 60 });
    setDetail(false);
    await nextCommit();
    expect(ui.sharedSources.get(thumb.tag)).toBe(hero.tag);
  });

  it("shows the view it flew from at once when it goes before landing: that one flies back", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="thumb" sharedTransitionTag="photo" />
        <Show when={detail()}>
          <View testID="hero" sharedTransitionTag="photo" />
        </Show>
      </View>
    ));
    fabric.setLayout(fabric.findByTestID(ROOT, "thumb"), { x: 0, y: 0, width: 50, height: 50, pageX: 5, pageY: 6 });
    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    fabric.setLayout(hero, { x: 0, y: 0, width: 400, height: 300, pageX: 0, pageY: 60 });
    setDetail(false);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "thumb").props.opacity ?? 1).toBe(1);
    // The hero's flight ends later (deleted): nothing changes.
    ui.endShared(hero.tag);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "thumb").props.opacity ?? 1).toBe(1);
  });

  it("hides the view a counterpart flies back from, when an exiting ancestor still shows it", async () => {
    const [detail, setDetail] = createSignal(false);
    await mount(() => (
      <View>
        <View testID="thumb" sharedTransitionTag="photo" />
        <Show when={detail()}>
          <View testID="screen" exiting={FadeOut}>
            <View testID="hero" sharedTransitionTag="photo" />
          </View>
        </Show>
      </View>
    ));
    const thumb = fabric.findByTestID(ROOT, "thumb");
    fabric.setLayout(thumb, { x: 0, y: 0, width: 50, height: 50, pageX: 5, pageY: 6 });
    setDetail(true);
    await nextCommit();
    const hero = fabric.findByTestID(ROOT, "hero");
    fabric.setLayout(fabric.findByTestID(ROOT, "screen"), { x: 0, y: 0, width: 400, height: 800, pageX: 0, pageY: 0 });
    fabric.setLayout(hero, { x: 0, y: 0, width: 400, height: 300, pageX: 0, pageY: 60 });
    expect(hero.props.opacity).toBeUndefined();

    setDetail(false);
    await nextCommit();
    // The screen fades out as a ghost, with the hero in it: hidden, since the thumb flies from it.
    expect(fabric.findByTestID(ROOT, "screen")).toBeDefined();
    expect(fabric.findByTestID(ROOT, "hero").props.opacity).toBe(0);
    expect(ui.sharedStarts[1]![0]).toBe(thumb.tag);
  });

  describe("scopes", () => {
    // A stack's screens: `a` below, `b`, then `c` pushed; the group pairs `b` and `c`.
    const group = { matches: (x?: string, y?: string) => x === y || (x !== "a" && y !== "a") };
    const Screen = (props: { key: string; children: JSX.Element }) => (
      <SharedTransitionScopeContext value={{ group, key: props.key }}>{props.children}</SharedTransitionScopeContext>
    );

    it("flies only between the scopes its group pairs: the screen below, not one further down", async () => {
      const [pushed, setPushed] = createSignal(false);
      await mount(() => (
        <View>
          <Screen key="a"><View testID="a" sharedTransitionTag="avatar" /></Screen>
          <Screen key="b"><View testID="b" sharedTransitionTag="avatar" /></Screen>
          <Show when={pushed()}>
            <Screen key="c"><View testID="c" sharedTransitionTag="avatar" /></Screen>
          </Show>
        </View>
      ));
      fabric.setLayout(fabric.findByTestID(ROOT, "a"), { x: 0, y: 0, width: 10, height: 10, pageX: 1, pageY: 1 });
      const b = fabric.findByTestID(ROOT, "b");
      fabric.setLayout(b, { x: 0, y: 0, width: 20, height: 20, pageX: 2, pageY: 2 });
      setPushed(true);
      await nextCommit();
      const c = fabric.findByTestID(ROOT, "c");
      // Between two screens: a crossfade, as the style doesn't say.
      expect(ui.sharedStarts).toEqual([[c.tag, { x: 2, y: 2, width: 20, height: 20, config: { ...SharedTransition.config, crossfade: true } }]]);
      expect(ui.sharedSources.get(c.tag)).toBe(b.tag);
    });

    it("keeps the style's own crossfade setting between screens", async () => {
      const [pushed, setPushed] = createSignal(false);
      await mount(() => (
        <View>
          <Screen key="b"><View testID="b" sharedTransitionTag="avatar" /></Screen>
          <Show when={pushed()}>
            <Screen key="c">
              <View testID="c" sharedTransitionTag="avatar" sharedTransitionStyle={LinearTransition.crossfade(false)} />
            </Screen>
          </Show>
        </View>
      ));
      fabric.setLayout(fabric.findByTestID(ROOT, "b"), { x: 0, y: 0, width: 20, height: 20, pageX: 2, pageY: 2 });
      setPushed(true);
      await nextCommit();
      expect(ui.sharedStarts[0]![1].config).toEqual({ type: "timing", duration: 300, crossfade: false });
    });

    it("matches only within a SharedTransitionBoundary", async () => {
      const [shown, setShown] = createSignal(false);
      await mount(() => (
        <View>
          <SharedTransitionBoundary><View testID="one" sharedTransitionTag="photo" /></SharedTransitionBoundary>
          <SharedTransitionBoundary>
            <Show when={shown()}><View testID="two" sharedTransitionTag="photo" /></Show>
          </SharedTransitionBoundary>
          <Show when={shown()}><View testID="outside" sharedTransitionTag="photo" /></Show>
        </View>
      ));
      fabric.setLayout(fabric.findByTestID(ROOT, "one"), { x: 0, y: 0, width: 20, height: 20, pageX: 2, pageY: 2 });
      setShown(true);
      await nextCommit();
      expect(ui.sharedStarts).toEqual([]);
    });
  });
});
