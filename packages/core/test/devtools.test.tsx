import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSignal, For, Show } from "solid-js";
import { render } from "@solid-native/renderer";
import { DeviceEventEmitter, FakeFabric, nextCommit, type FakeNode } from "@solid-native/renderer/testing";
import { BINDING, installDevtools, type DevtoolsApi } from "@solid-native/renderer/devtools";
import { Pressable, Text, View } from "@solid-native/core";
import { ElementInspector } from "../src/element-inspector";

const ROOT = 51;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;
let events: { method: string; params: Record<string, any> }[];
let api: DevtoolsApi;

beforeEach(() => {
  fabric = new FakeFabric().install();
  installDevtools();
  api = (globalThis as any).__SOLID_NATIVE_DEVTOOLS__;
  events = [];
  (globalThis as any)[BINDING] = (payload: string) => events.push(...JSON.parse(payload));
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  delete (globalThis as any)[BINDING];
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
  // The last test's teardown reports removals too.
  await settle();
  events = [];
}
/** Lets the devtools' batched events out. */
const settle = () => new Promise((r) => setTimeout(r, 5));

type Node = { nodeId: number; nodeName: string; nodeType: number; nodeValue: string; attributes?: string[]; children?: Node[]; childNodeCount?: number };
const attrs = (n: Node) => Object.fromEntries((n.attributes ?? []).flatMap((v, i, a) => (i % 2 ? [] : [[v, a[i + 1]]])));
const markup = (n: Node): string =>
  n.nodeType === 3 ? JSON.stringify(n.nodeValue) : `<${n.nodeName}${n.children ? `>${n.children.map(markup).join("")}</${n.nodeName}>` : "/>"}`;

function Card(props: { title: string }) {
  return (
    <View testID="card" style={{ padding: 8, backgroundColor: "white" }}>
      <Text>{props.title}</Text>
    </View>
  );
}

describe("devtools (the Elements tab's app side)", () => {
  it("describes the host tree as an XML document: views by name, props as attributes, style as one, the component that made each", async () => {
    await mount(() => (
      <View style={{ flex: 1 }}>
        <Card title="Hello" />
        <Pressable testID="button" onPress={() => {}}>
          <Text>Go</Text>
        </Pressable>
      </View>
    ));
    const doc = api.document(-1) as unknown as Node;
    expect(doc).toMatchObject({ nodeId: 1, nodeType: 9, xmlVersion: "1.0" });
    expect(markup(doc.children![0]!)).toBe('<Surface><View><View><Text>"Hello"</Text></View><View><Text>"Go"</Text></View></View></Surface>');
    const card = doc.children![0]!.children![0]!.children![0]!;
    expect(attrs(card)).toMatchObject({ component: "Card", testID: "card", style: "padding: 8; backgroundColor: white" });
    const button = doc.children![0]!.children![0]!.children![1]!;
    // Pressable's responder handlers are left out; the others read as ƒ.
    expect(Object.keys(attrs(button)).filter((k) => k.startsWith("onResponder") || k.startsWith("onStartShould"))).toEqual([]);
    expect(attrs(button).onClick).toBe("ƒ");
  });

  it("sends only what was asked for, then reports changes to it", async () => {
    const [title, setTitle] = createSignal("A");
    const [items, setItems] = createSignal([1, 2]);
    const [shown, setShown] = createSignal(true);
    await mount(() => (
      <View testID="list">
        <For each={items()}>{(i) => <Text testID={`item-${i}`}>{title()}</Text>}</For>
        <Show when={shown()}>
          <View testID="extra" />
        </Show>
      </View>
    ));
    const surface = (api.document(1) as unknown as Node).children![0]!;
    expect(surface.children).toBeUndefined();
    const [list] = api.children(surface.nodeId) as unknown as Node[];
    expect(list!.childNodeCount).toBe(3);
    // The list's children weren't sent: only their count is reported.
    setItems([1, 2, 3]);
    await nextCommit();
    await settle();
    expect(events.map((e) => e.method)).toEqual(["DOM.childNodeCountUpdated"]);
    expect(events[0]!.params).toEqual({ nodeId: list!.nodeId, childNodeCount: 4 });

    events = [];
    const children = api.children(list!.nodeId, 2) as unknown as Node[];
    setTitle("B");
    setItems([1, 3]);
    setShown(false);
    await nextCommit();
    await settle();
    const removed = events.filter((e) => e.method === "DOM.childNodeRemoved").map((e) => e.params.nodeId);
    expect(removed).toEqual(expect.arrayContaining([children[1]!.nodeId, children[3]!.nodeId]));
    expect(events.filter((e) => e.method === "DOM.characterDataModified").map((e) => e.params.characterData)).toEqual(["B", "B"]);

    events = [];
    setShown(true);
    await nextCommit();
    await settle();
    expect(events).toEqual([{ method: "DOM.childNodeInserted", params: { parentNodeId: list!.nodeId, previousNodeId: children[2]!.nodeId, node: expect.objectContaining({ nodeName: "View", attributes: ["testID", "extra"] }) } }]);
  });

  it("reads layout, highlights a view without showing the highlight in the tree, and sets props from the tab", async () => {
    await mount(() => <Card title="Hi" />);
    const card = (api.document(-1) as unknown as Node).children![0]!.children![0]!;
    fabric.setLayout(fabric.findByTestID(ROOT, "card"), { x: 0, y: 0, width: 100, height: 50, pageX: 10, pageY: 20 });
    expect(api.layout(card.nodeId)).toEqual([10, 20, 100, 50]);

    api.highlight(card.nodeId);
    await nextCommit();
    const box = fabric.root(ROOT)!.at(-1)!;
    expect(box.props).toMatchObject({ position: "absolute", left: 10, top: 20, width: 100, height: 50, pointerEvents: "none" });
    expect((api.document(-1) as unknown as Node).children![0]!.children).toHaveLength(1);
    api.highlight(null);
    await nextCommit();
    expect(fabric.root(ROOT)).toHaveLength(1);

    api.setAttribute(card.nodeId, "style", "padding: 4; backgroundColor: red");
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "card").props).toMatchObject({ padding: 4, backgroundColor: 0xffff0000 | 0 });
  });

  it("resolves margin, border and padding as Yoga does, and draws each in the highlight", async () => {
    await mount(() => (
      <View testID="parent" style={{ width: 200 }}>
        <View testID="box" style={{ margin: 2, marginVertical: 4, marginTop: "10%", paddingHorizontal: 6, paddingLeft: 3, paddingStart: 1, borderWidth: 1, borderBottomWidth: 2 }} />
      </View>
    ));
    const doc = api.document(-1) as unknown as Node;
    const box = doc.children![0]!.children![0]!.children![0]!;
    fabric.setLayout(fabric.findByTestID(ROOT, "parent"), { x: 0, y: 0, width: 200, height: 100, pageX: 0, pageY: 0 });
    fabric.setLayout(fabric.findByTestID(ROOT, "box"), { x: 0, y: 0, width: 50, height: 40, pageX: 30, pageY: 40 });
    expect(api.box(box.nodeId)).toEqual({ rect: [30, 40, 50, 40], margin: [20, 2, 4, 2], border: [1, 1, 2, 1], padding: [0, 6, 0, 1] });

    api.highlight(box.nodeId);
    await nextCommit();
    const outer = fabric.root(ROOT)!.at(-1)!;
    expect(outer.props).toMatchObject({ left: 28, top: 20, width: 54, height: 64, borderTopWidth: 20, borderRightWidth: 2 });
    const border = outer.children[0]!;
    expect(border.props).toMatchObject({ borderBottomWidth: 2 });
    expect(border.children[0]!.props).toMatchObject({ borderLeftWidth: 1, borderRightWidth: 6 });
    api.highlight(null);
  });

  it("sets the style from the Styles pane, keeping values shown unchanged, and makes the selected view $0", async () => {
    const g = globalThis as any;
    await mount(() => <Card title="Hi" />);
    const card = (api.document(-1) as unknown as Node).children![0]!.children![0]!;
    const transform = [{ rotate: "1deg" }];
    api.setAttribute(card.nodeId, "style", `padding: 8; transform: ${JSON.stringify(transform)}`);
    const before = api.style(card.nodeId);
    api.setStyle(card.nodeId, [...before, ["marginLeft", "4px"], ["opacity", "0.5"]]);
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "card").props).toMatchObject({ padding: 8, marginLeft: 4, opacity: 0.5 });
    expect(api.style(card.nodeId).map(([k]) => k)).toEqual(["padding", "transform", "marginLeft", "opacity"]);

    const text = (api.document(-1) as unknown as Node).children![0]!.children![0]!.children![0]!;
    api.inspected(card.nodeId);
    api.inspected(text.nodeId);
    expect(g.$0?.viewName).toBe("RCTText");
    expect(g.$1?.testID ?? g.$1?.nativeProps.testID).toBe("card");
    for (const k of ["$0", "$1", "$2", "$3", "$4"]) delete g[k];
  });

  it("selects the view under a touch while inspecting, revealing the path to it", async () => {
    await mount(() => (
      <View testID="outer" style={{ flex: 1 }}>
        <Card title="Hi" />
      </View>
    ));
    api.document(1);
    fabric.setLayout(fabric.findByTestID(ROOT, "outer"), { x: 0, y: 0, width: 400, height: 800, pageX: 0, pageY: 0 });
    fabric.setLayout(fabric.findByTestID(ROOT, "card"), { x: 0, y: 0, width: 100, height: 50, pageX: 10, pageY: 20 });
    api.inspect(true);
    await nextCommit();
    const layer: FakeNode = fabric.root(ROOT)!.at(-1)!;
    fabric.touch(layer, "Start", { pageX: 20, pageY: 30 });
    fabric.touch(layer, "End", { pageX: 20, pageY: 30 });
    await nextCommit();
    await settle();
    const requested = events.find((e) => e.method === "Overlay.inspectNodeRequested");
    expect(requested?.params.backendNodeId).toBe(fabric.findByTestID(ROOT, "card").tag);
    expect(events.filter((e) => e.method === "DOM.setChildNodes").length).toBeGreaterThan(0);
    expect(api.describe(requested!.params.backendNodeId)).toMatchObject({ nodeName: "View" });
    api.inspect(false);
    await nextCommit();
    expect(fabric.root(ROOT)).toHaveLength(1);
  });
  it("draws the dev menu's Element Inspector: touch a view to see it, lift to select it in DevTools", async () => {
    function Screen() {
      return (
        <View testID="outer" style={{ flex: 1 }}>
          <Card title="Hi" />
        </View>
      );
    }
    await mount(() => (
      <>
        <Screen />
        <ElementInspector />
      </>
    ));
    expect(fabric.findAll(ROOT, (n) => n.props.testID === "elementInspector")).toHaveLength(0);

    DeviceEventEmitter.emit("toggleElementInspector");
    await nextCommit();
    const inspector = fabric.findByTestID(ROOT, "elementInspector");
    // The inspector's own views stay out of DevTools' tree.
    expect((api.document(-1) as unknown as Node).children![0]!.children!.map((c) => attrs(c).testID)).toEqual(["outer"]);
    fabric.setLayout(fabric.findByTestID(ROOT, "outer"), { x: 0, y: 0, width: 400, height: 800, pageX: 0, pageY: 0 });
    fabric.setLayout(fabric.findByTestID(ROOT, "card"), { x: 0, y: 0, width: 100, height: 50, pageX: 10, pageY: 20 });

    const layer = inspector.children[0]!;
    fabric.touch(layer, "Start", { pageX: 20, pageY: 30 });
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "elementInspectorName").children.map((c) => c.props.text).join("")).toContain("View");
    const path = fabric.findByTestID(ROOT, "elementInspectorPath").children.map((c) => c.props.text).join("");
    expect(path).toBe("Screen › Card");
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain("padding");

    fabric.touch(layer, "End", { pageX: 20, pageY: 30 });
    await nextCommit();
    await settle();
    expect(events.find((e) => e.method === "Overlay.inspectNodeRequested")?.params.backendNodeId).toBe(fabric.findByTestID(ROOT, "card").tag);
    expect((globalThis as any).$0?.nativeProps.testID).toBe("card");
    for (const k of ["$0", "$1", "$2", "$3", "$4"]) delete (globalThis as any)[k];

    DeviceEventEmitter.emit("toggleElementInspector");
    await nextCommit();
    expect(fabric.findAll(ROOT, (n) => n.props.testID === "elementInspector")).toHaveLength(0);
  });
});
