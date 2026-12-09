import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerEventTypes, render, type HostNode, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { ScrollView, Text, View, type ScrollViewNode } from "@vipierozan99/solid-native-core";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 11;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
  fabric.resetCalls();
}

const textOf = (node: FakeNode): string =>
  node.viewName === "RCTRawText" ? String(node.props.text) : node.children.map(textOf).join("");

describe("mounting", () => {
  it("mounts the whole tree in one commit, with flattened style and processed colors", async () => {
    dispose = render(
      () => (
        <View style={[{ flex: 1 }, { backgroundColor: "red" }]}>
          <Text>Hello</Text>
        </View>
      ),
      ROOT,
    );
    await nextCommit();

    expect(fabric.toJSON(ROOT)).toEqual([
      {
        type: "RCTView",
        props: { flex: 1, backgroundColor: 0xffff0000 | 0 },
        children: [{ type: "RCTText", props: {}, children: ["Hello"] }],
      },
    ]);
    // Plus the surface wrapper: RNGH's root view and its gesture host.
    expect(fabric.calls).toMatchObject({ completeRoot: 1, createNode: 5, cloneNodeWithNewChildren: 0 });
  });

  it("renders nested Text as RCTVirtualText", async () => {
    await mount(() => (
      <Text>
        Hello <Text style={{ fontWeight: "bold" }}>world</Text>
      </Text>
    ));

    expect(fabric.toJSON(ROOT)).toEqual([
      {
        type: "RCTText",
        props: {},
        children: ["Hello ", { type: "RCTVirtualText", props: { fontWeight: "bold" }, children: ["world"] }],
      },
    ]);
  });

  it("renders Text as RCTVirtualText when control flow puts it inside a Text", async () => {
    const [shown, setShown] = createSignal(false);
    await mount(() => (
      <Text>
        a
        <Show when={shown()}>
          <Text>b</Text>
        </Show>
        <View>
          <Text>c</Text>
        </View>
      </Text>
    ));
    setShown(true);
    await nextCommit();

    const [outer] = fabric.root(ROOT)!;
    expect(outer!.viewName).toBe("RCTText");
    expect(outer!.children.map((c: FakeNode) => c.viewName)).toEqual(["RCTRawText", "RCTVirtualText", "RCTView"]);
    expect(outer!.children[2]!.children[0]!.viewName).toBe("RCTText");
  });

  it("updates only dynamic props, and spread props reactively", async () => {
    const [color, setColor] = createSignal("red");
    const [props, setProps] = createSignal<Record<string, unknown>>({ testID: "a" });
    await mount(() => (
      <View testID="static" style={{ backgroundColor: color() }}>
        <View {...props()} />
      </View>
    ));
    setColor("blue");
    setProps({ testID: "b" });
    await nextCommit();

    const [outer] = fabric.root(ROOT)!;
    expect(outer!.props).toEqual({ testID: "static", backgroundColor: 0xff0000ff | 0 });
    expect(outer!.children[0]!.props).toEqual({ testID: "b" });
  });

  it("rejects raw text outside <Text>, like React Native", () => {
    allowDiagnostics("REACTIVITY_HALTED");
    expect(() => render(() => <View>oops</View>, ROOT)).toThrow(/Text strings must be rendered within a <Text>/);
  });

  it("clears the surface on dispose", async () => {
    await mount(() => <View />);
    dispose!();
    dispose = undefined;

    expect(fabric.root(ROOT)).toEqual([]);
    expect(fabric.calls.completeRoot).toBe(1);
  });
});

describe("updates", () => {
  it("commits a tap at the end of its task, cloning only the changed path", async () => {
    await mount(() => {
      const [count, setCount] = createSignal(0);
      return (
        <View testID="root">
          <View testID="static">
            <Text>Static</Text>
          </View>
          <View testID="button" onTouchEnd={() => setCount(count() + 1)}>
            <Text>{`Count: ${count()}`}</Text>
          </View>
        </View>
      );
    });
    const staticBefore = fabric.findByTestID(ROOT, "static");

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "button"), "topTouchEnd");

    // No await: the event is a task, and the commit runs at its end (FakeFabric.runTask).
    expect(textOf(fabric.findByTestID(ROOT, "button"))).toBe("Count: 1");
    expect(fabric.calls).toEqual({
      createNode: 0,
      cloneNodeWithNewProps: 1, // the raw text
      cloneNodeWithNewChildren: 5, // Text, button View, root View, then the surface wrapper's two
      cloneNodeWithNewChildrenAndProps: 0,
      appendChild: 0,
      completeRoot: 1,
    });
    // The untouched sibling subtree is shared by pointer, so Fabric's differ skips it.
    expect(fabric.findByTestID(ROOT, "static")).toBe(staticBefore);
  });

  it("commits once for events delivered in one batch, like a tap's down and up", async () => {
    const log: string[] = [];
    await mount(() => {
      const [count, setCount] = createSignal(0);
      return (
        <View
          testID="button"
          onTouchStart={() => setCount(count() + 1)}
          onTouchEnd={() => {
            // Solid ran the first handler's work before this event: no stale read.
            log.push(`end saw ${count()}`);
            setCount(count() + 1);
          }}
        >
          <Text>{`Count: ${count()}`}</Text>
        </View>
      );
    });
    const button = fabric.findByTestID(ROOT, "button");

    fabric.runTask(() => {
      fabric.dispatchEvent(button, "topTouchStart");
      fabric.dispatchEvent(button, "topTouchEnd");
      expect(fabric.calls.completeRoot).toBe(0);
    });

    expect(log).toEqual(["end saw 1"]);
    expect(textOf(fabric.findByTestID(ROOT, "button"))).toBe("Count: 2");
    expect(fabric.calls.completeRoot).toBe(1);
  });

  it("commits pending changes before measuring, so layout reads are current", async () => {
    const [wide, setWide] = createSignal(false);
    let host!: HostNode;
    await mount(() => <View ref={(node: HostNode) => (host = node)} style={{ width: wide() ? 200 : 100 }} />);
    const widths: number[] = [];

    fabric.runTask(() => {
      setWide(true);
      host.measure((_x, _y, width) => widths.push(width));
      expect(fabric.calls.completeRoot).toBe(1);
      expect(fabric.root(ROOT)![0]!.props.width).toBe(200);
    });

    // Nothing was left for the end of the task to commit.
    expect(fabric.calls.completeRoot).toBe(1);
    expect(widths).toHaveLength(1);
  });

  it("doesn't measure a node that has left the tree, like React's host instances", async () => {
    const [shown, setShown] = createSignal(true);
    let host!: HostNode;
    await mount(() => (
      <Show when={shown()}>
        <View testID="box" ref={(node: HostNode) => (host = node)} />
      </Show>
    ));
    fabric.setLayout(fabric.findByTestID(ROOT, "box"), { x: 1, y: 2, width: 30, height: 40, pageX: 1, pageY: 2 });
    const calls: number[][] = [];
    host.measure((...args) => calls.push(args));
    expect(calls).toEqual([[1, 2, 30, 40, 1, 2]]);

    // Removed in this task: measure commits that first, then finds the node gone.
    setShown(false);
    host.measure((...args) => calls.push(args));
    expect(calls).toHaveLength(1);
  });

  it("measures in the window and relative to an ancestor, as RN's refs do", async () => {
    const [shown, setShown] = createSignal(true);
    let list!: HostNode;
    let row!: HostNode;
    let other!: HostNode;
    await mount(() => (
      <View>
        <View testID="list" ref={(node: HostNode) => (list = node)}>
          <Show when={shown()}>
            <View testID="row" ref={(node: HostNode) => (row = node)} />
          </Show>
        </View>
        <View testID="other" ref={(node: HostNode) => (other = node)} />
      </View>
    ));
    fabric.setLayout(fabric.findByTestID(ROOT, "list"), { x: 0, y: 100, width: 400, height: 600, pageX: 0, pageY: 100 });
    fabric.setLayout(fabric.findByTestID(ROOT, "row"), { x: 10, y: 250, width: 380, height: 50, pageX: 10, pageY: 350 });
    const calls: unknown[][] = [];
    row.measureInWindow((...args) => calls.push(["window", ...args]));
    row.measureLayout(list, (...args) => calls.push(["layout", ...args]), () => calls.push(["fail"]));
    // Not an ancestor: Fabric can't tell.
    row.measureLayout(other, () => calls.push(["layout?"]), () => calls.push(["fail"]));
    expect(calls).toEqual([["window", 10, 350, 380, 50], ["layout", 10, 250, 380, 50], ["fail"]]);

    calls.length = 0;
    setShown(false);
    row.measureInWindow(() => calls.push(["window"]));
    row.measureLayout(list, () => calls.push(["layout"]), () => calls.push(["fail"]));
    expect(calls).toEqual([["fail"]]);
  });

  it("gives a ScrollView's ref RN's scrollTo, scrollToEnd and flashScrollIndicators", async () => {
    let scroller!: ScrollViewNode;
    await mount(() => (
      <ScrollView testID="scroll" ref={scroller}>
        <View />
      </ScrollView>
    ));
    scroller.scrollTo({ y: 300 });
    scroller.scrollTo({ x: 20, animated: false });
    scroller.scrollToEnd();
    scroller.flashScrollIndicators();
    const tag = fabric.findByTestID(ROOT, "scroll").tag;
    expect(fabric.commands.filter(([t]) => t === tag).map(([, name, args]) => [name, args])).toEqual([
      ["scrollTo", [0, 300, true]],
      ["scrollTo", [20, 0, false]],
      ["scrollToEnd", [true]],
      ["flashScrollIndicators", []],
    ]);
  });

  it("updates mixed static/dynamic text in place, keeping the static text node", async () => {
    const [count, setCount] = createSignal(0);
    await mount(() => <Text testID="label">Count: {count()}</Text>);
    const [staticText] = fabric.findByTestID(ROOT, "label").children;

    setCount(1);
    await nextCommit();

    const label = fabric.findByTestID(ROOT, "label");
    expect(textOf(label)).toBe("Count: 1");
    expect(label.children[0]).toBe(staticText);
    // The label, then the surface wrapper's two nodes.
    expect(fabric.calls).toMatchObject({ createNode: 0, cloneNodeWithNewProps: 1, cloneNodeWithNewChildren: 3 });
  });

  it("renders a null slot next to other children without a stray text node", async () => {
    const [on, setOn] = createSignal(false);
    await mount(() => (
      <View testID="parent">
        <Text>a</Text>
        {on() ? <Text>b</Text> : null}
      </View>
    ));
    const texts = () => fabric.findByTestID(ROOT, "parent").children.map(textOf);
    expect(texts()).toEqual(["a"]);

    setOn(true);
    await nextCommit();
    expect(texts()).toEqual(["a", "b"]);
  });

  it("batches writes from the same tick into one commit", async () => {
    const [a, setA] = createSignal("a");
    const [b, setB] = createSignal("b");
    await mount(() => (
      <View>
        <Text>{a()}</Text>
        <Text>{b()}</Text>
      </View>
    ));

    setA("A");
    setB("B");
    await nextCommit();

    expect(fabric.calls.completeRoot).toBe(1);
    expect(fabric.root(ROOT)!.map(textOf)).toEqual(["AB"]);
  });

  it("sends removed style keys as null so Fabric resets them", async () => {
    const [on, setOn] = createSignal(true);
    await mount(() => <View testID="box" style={{ width: 10, backgroundColor: on() ? "#00ff0080" : undefined }} />);
    expect(fabric.findByTestID(ROOT, "box").props).toEqual({ testID: "box", width: 10, backgroundColor: 0x8000ff00 | 0 });

    setOn(false);
    await nextCommit();

    expect(fabric.findByTestID(ROOT, "box").props).toEqual({ testID: "box", width: 10 });
    expect(fabric.calls.cloneNodeWithNewProps).toBe(1);
  });

  it("toggles Show without sending Solid's anchor nodes to native", async () => {
    const [on, setOn] = createSignal(false);
    await mount(() => (
      <View testID="parent">
        <Text>A</Text>
        <Show when={on()}>
          <Text>B</Text>
        </Show>
        <Text>C</Text>
      </View>
    ));
    const texts = () => fabric.findByTestID(ROOT, "parent").children.map(textOf);
    expect(texts()).toEqual(["A", "C"]);

    setOn(true);
    await nextCommit();
    expect(texts()).toEqual(["A", "B", "C"]);

    setOn(false);
    await nextCommit();
    expect(texts()).toEqual(["A", "C"]);
    expect(fabric.findAll(ROOT, (n) => n.viewName.startsWith("__"))).toEqual([]);
  });
});

describe("lists", () => {
  it("inserts, removes and reorders with For, reusing native nodes on moves", async () => {
    const [items, setItems] = createSignal(["a", "b", "c"]);
    await mount(() => (
      <View testID="list">
        <For each={items()}>{(item) => <Text>{item}</Text>}</For>
      </View>
    ));
    const list = () => fabric.findByTestID(ROOT, "list").children;
    const tagOf = (text: string) => list().find((n) => textOf(n) === text)!.tag;
    const tagA = tagOf("a");

    setItems(["a", "x", "b", "c"]);
    await nextCommit();
    expect(list().map(textOf)).toEqual(["a", "x", "b", "c"]);

    setItems(["c", "b", "a"]);
    await nextCommit();
    expect(list().map(textOf)).toEqual(["c", "b", "a"]);
    expect(tagOf("a")).toBe(tagA);

    setItems([]);
    await nextCommit();
    expect(list()).toEqual([]);
  });
});

describe("events", () => {
  it("tells native a handler exists with `true` and routes the event back to it", async () => {
    const layouts: unknown[] = [];
    await mount(() => <View testID="box" onLayout={(e) => layouts.push(e.nativeEvent.layout)} />);
    const box = fabric.findByTestID(ROOT, "box");
    expect(box.props.onLayout).toBe(true);

    fabric.dispatchEvent(box, "topLayout", { layout: { x: 0, y: 0, width: 10, height: 20 } });
    expect(layouts).toEqual([{ x: 0, y: 0, width: 10, height: 20 }]);
  });

  it("bubbles touch events to ancestors until stopPropagation", async () => {
    const log: string[] = [];
    await mount(() => (
      <View onTouchEnd={() => log.push("outer")}>
        <View onTouchEnd={() => log.push("middle")}>
          <View testID="inner" onTouchEnd={() => log.push("inner")} />
        </View>
      </View>
    ));

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "inner"), "topTouchEnd");
    expect(log).toEqual(["inner", "middle", "outer"]);
  });

  it("runs capture handlers from the root down, then bubble handlers back up, like React", async () => {
    const log: string[] = [];
    await mount(() => (
      <View onTouchStartCapture={() => log.push("outer capture")} onTouchStart={() => log.push("outer")}>
        <View onTouchStartCapture={() => log.push("inner capture")} testID="inner" onTouchStart={() => log.push("inner")} />
      </View>
    ));

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "inner"), "topTouchStart");
    expect(log).toEqual(["outer capture", "inner capture", "inner", "outer"]);
  });

  it("stops at stopPropagation in either phase", async () => {
    const log: string[] = [];
    await mount(() => (
      <View
        onTouchStartCapture={(e: NativeSyntheticEvent) => {
          log.push("outer capture");
          e.stopPropagation();
        }}
        onTouchStart={() => log.push("outer")}
      >
        <View testID="inner" onTouchStart={() => log.push("inner")} />
      </View>
    ));

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "inner"), "topTouchStart");
    expect(log).toEqual(["outer capture"]);
  });

  it("delivers direct events only to their target", async () => {
    const log: string[] = [];
    await mount(() => (
      <View onLayout={() => log.push("outer layout")} onScroll={() => log.push("outer scroll")} onFancy={() => log.push("outer fancy")}>
        <View testID="inner" onLayout={() => log.push("inner layout")} onFancy={() => log.push("inner fancy")} />
      </View>
    ));
    const inner = fabric.findByTestID(ROOT, "inner");

    fabric.dispatchEvent(inner, "topLayout");
    fabric.dispatchEvent(inner, "topScroll");
    // Not in any config: direct, with the handler name derived from the type.
    fabric.dispatchEvent(inner, "topFancy");
    expect(log).toEqual(["inner layout", "inner fancy"]);
  });

  it("captures pointer enter and leave through ancestors but bubbles them only at the target", async () => {
    const log: string[] = [];
    await mount(() => (
      <View onPointerEnterCapture={() => log.push("outer capture")} onPointerEnter={() => log.push("outer")}>
        <View testID="inner" onPointerEnter={() => log.push("inner")} />
      </View>
    ));

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "inner"), "topPointerEnter");
    expect(log).toEqual(["outer capture", "inner"]);
  });

  it("bubbles event types a native component registers", async () => {
    registerEventTypes({ bubbling: { topWobble: { bubbled: "onWobble", captured: "onWobbleCapture" } } });
    const log: string[] = [];
    await mount(() => (
      <View onWobble={() => log.push("outer")}>
        <View testID="inner" onWobble={() => log.push("inner")} />
      </View>
    ));

    fabric.dispatchEvent(fabric.findByTestID(ROOT, "inner"), "topWobble");
    expect(log).toEqual(["inner", "outer"]);
  });
});

describe("async", () => {
  it("doesn't update reused text nodes until every async read in the transition settles", async () => {
    const [query, setQuery] = createSignal("a");
    const resolvers: Record<string, (value: string) => void> = {};
    const request = (name: string, q: string) =>
      new Promise<string>((r) => (resolvers[name] = (v) => r(`${q}:${v}`)));
    await mount(() => {
      const fast = createMemo(() => request("fast", query()));
      const slow = createMemo(() => request("slow", query()));
      return (
        <Loading fallback={<Text>Loading</Text>}>
          <Text testID="fast">Fast: {fast()}</Text>
          <Text testID="slow">Slow: {slow()}</Text>
        </Loading>
      );
    });
    resolvers.fast!("1");
    resolvers.slow!("1");
    await nextCommit();
    const label = (id: string) => textOf(fabric.findByTestID(ROOT, id));
    expect([label("fast"), label("slow")]).toEqual(["Fast: a:1", "Slow: a:1"]);

    setQuery("b");
    await nextCommit();
    resolvers.fast!("2");
    await nextCommit();
    // "fast" has settled, but the transition is held until "slow" settles too.
    expect([label("fast"), label("slow")]).toEqual(["Fast: a:1", "Slow: a:1"]);

    fabric.resetCalls();
    resolvers.slow!("2");
    await nextCommit();
    expect([label("fast"), label("slow")]).toEqual(["Fast: b:2", "Slow: b:2"]);
    expect(fabric.calls).toMatchObject({ completeRoot: 1, createNode: 0 });
  });

  it("shows the fallback, then keeps the old tree on screen until a refetch settles", async () => {
    const [query, setQuery] = createSignal("a");
    let resolve!: (value: string) => void;
    await mount(() => {
      const result = createMemo(() => {
        const q = query();
        return new Promise<string>((r) => (resolve = (v) => r(`${q}:${v}`)));
      });
      return (
        <View testID="root">
          <Loading fallback={<Text>Loading</Text>}>
            <Text>{result()}</Text>
          </Loading>
        </View>
      );
    });
    const content = () => textOf(fabric.findByTestID(ROOT, "root"));
    expect(content()).toBe("Loading");

    resolve("one");
    await nextCommit();
    expect(content()).toBe("a:one");

    setQuery("b");
    await nextCommit();
    fabric.resetCalls();
    expect(content()).toBe("a:one");

    resolve("two");
    await nextCommit();
    expect(content()).toBe("b:two");
    expect(fabric.calls.completeRoot).toBe(1);
  });
});

describe("ViewProps types", () => {
  it("take RN's props, refs and any native event, and reject unknown props", () => {
    // Compiled, not rendered: the checks are tsc's.
    const views = () => [
      <View pointerEvents="none" collapsable={false} ref={(node) => node} onWobble={() => {}} onScrollUI={() => {}} />,
      // @ts-expect-error a typo of testID
      <View testId="x" />,
      // @ts-expect-error not a pointerEvents value
      <View pointerEvents="nothing" />,
    ];
    expect(typeof views).toBe("function");
  });
});
