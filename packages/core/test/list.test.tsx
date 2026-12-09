import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal, OBSERVE, untrack } from "solid-js";
import { render, resetDevWarnings } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { List, ScrollView, SectionList, Text, View, type ListHandle, type ViewToken } from "@vipierozan99/solid-native-core";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 41;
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
}

const items = (n: number) => Array.from({ length: n }, (_, i) => `item ${i}`);

/** The rows on screen (not hidden), top to bottom, by their testID. */
function rows(): string[] {
  const list = fabric.findByTestID(ROOT, "list");
  const out: string[] = [];
  const walk = (node: FakeNode, hidden: boolean) => {
    const off = hidden || (node.props.style as { display?: string } | undefined)?.display === "none" || node.props.display === "none";
    const id = node.props.testID;
    if (!off && typeof id === "string" && id.startsWith("row:")) out.push(id.slice(4));
    for (const child of node.children) walk(child, off);
  };
  walk(list, false);
  return out;
}

/** The row nodes by text, hidden ones included, to follow a node across recycling. */
const rowNodes = () => fabric.findAll(ROOT, (n) => typeof n.props.testID === "string" && (n.props.testID as string).startsWith("row:"));

async function layout(height: number) {
  fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topLayout", { layout: { x: 0, y: 0, width: 400, height } });
  await nextCommit();
}

async function scroll(y: number) {
  fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topScroll", { contentOffset: { x: 0, y } });
  await nextCommit();
}

/** The two spacers' heights: the list's content is [top spacer, ...rows, bottom spacer]. */
function spacers(): [number, number] {
  const list = fabric.findByTestID(ROOT, "list");
  const content = list.children[0]!;
  const height = (n: FakeNode) => (n.props.style as { height?: number } | undefined)?.height ?? (n.props.height as number);
  return [height(content.children[0]!), height(content.children[content.children.length - 1]!)];
}

const Row = (props: { item: () => string }) => <View testID={`row:${props.item()}`} />;

describe("List", () => {
  it("shows its last rows at an offset past them (a bounce, a scroll past the end)", async () => {
    await mount(() => (
      <List testID="list" each={items(50)} itemHeight={40} overscan={0}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(400);
    await scroll(5000);
    expect(rows().at(-1)).toBe("item 49");
    expect(rows()).toHaveLength(10);
    await scroll(-80);
    expect(rows()[0]).toBe("item 0");
  });

  it("takes ref={handle}, a variable, as Solid's components do", async () => {
    let handle!: ListHandle;
    await mount(() => (
      <List testID="list" each={items(100)} estimatedItemHeight={20} ref={handle}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(100);
    handle.scrollToOffset(40);
    const tag = fabric.findByTestID(ROOT, "list").tag;
    expect(fabric.commands.map(([t, name]) => [t, name])).toEqual([[tag, "scrollTo"]]);
  });

  it("follows the target row when measuring moves it", async () => {
    let handle!: ListHandle;
    await mount(() => (
      <List testID="list" each={items(100)} estimatedItemHeight={20} overscan={0} ref={(h) => (handle = h)}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(100);
    handle.scrollToIndex(50);
    const tag = fabric.findByTestID(ROOT, "list").tag;
    expect(fabric.commands).toEqual([[tag, "scrollTo", [0, 1000, false]]]);
    // Rows 0..5 measure 40: the estimate for the rest is 40, so row 50 is at 2000.
    const slots = fabric.findByTestID(ROOT, "list").children[0]!.children.slice(1, -1);
    for (const slot of slots.slice(0, 6)) fabric.dispatchEvent(slot, "topLayout", { layout: { x: 0, y: 0, width: 400, height: 40 } });
    await nextCommit();
    expect(fabric.commands.at(-1)).toEqual([tag, "scrollTo", [0, 2000, false]]);
  });


  it("renders the rows in and near the viewport, with spacers for the rest", async () => {
    await mount(() => (
      <List testID="list" each={items(1000)} itemHeight={50} overscan={100}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    // 0..500 visible, 100 more below: rows 0..12.
    expect(rows()).toEqual(items(13));
    expect(spacers()).toEqual([0, (1000 - 13) * 50]);

    await scroll(5000);
    // 4900..5600: rows 98..112.
    expect(rows()).toEqual(items(113).slice(98));
    expect(spacers()).toEqual([98 * 50, (1000 - 113) * 50]);

    // The window ends at 5650. Until the screen's bottom comes within a quarter of the
    // overscan (25 dp) of it, the window stays...
    await scroll(5125);
    expect(rows()).toEqual(items(113).slice(98));
    // ...then it moves to the full overscan again.
    await scroll(5130);
    expect(rows()).toEqual(items(115).slice(100));
  });

  it("reuses the native views of rows that scroll out", async () => {
    await mount(() => (
      <List testID="list" each={items(1000)} itemHeight={50} overscan={0}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    const before = new Set(rowNodes().map((n) => n.tag));
    for (let y = 0; y < 20000; y += 130) await scroll(y);
    await scroll(20000);
    // Scrolling through 400 rows created none: each slot's view took another row.
    expect(new Set(rowNodes().map((n) => n.tag))).toEqual(before);
    expect(rows()).toEqual(items(411).slice(400));
  });

  it("measures rows without a fixed height, and estimates the rest by them", async () => {
    await mount(() => (
      <List testID="list" each={items(100)} estimatedItemHeight={20} overscan={0}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(100);
    // 100 dp at the 20 dp estimate: rows 0..5.
    expect(rows()).toEqual(items(6));
    expect(spacers()).toEqual([0, 94 * 20]);
    // They measure 40 each: the unmeasured ones are now estimated at 40 too.
    const slots = fabric.findByTestID(ROOT, "list").children[0]!.children.slice(1, -1);
    for (const slot of slots.slice(0, 6)) fabric.dispatchEvent(slot, "topLayout", { layout: { x: 0, y: 0, width: 400, height: 40 } });
    await nextCommit();
    // The rendered rows still cover the screen, so they stay.
    expect(rows()).toEqual(items(6));
    expect(spacers()).toEqual([0, 94 * 40]);
  });

  it("forgets the heights of items that leave it", async () => {
    const [list, setList] = createSignal(items(100));
    await mount(() => (
      <List testID="list" each={list()} estimatedItemHeight={20} overscan={0}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(100);
    const slots = fabric.findByTestID(ROOT, "list").children[0]!.children.slice(1, -1);
    for (const slot of slots.slice(0, 6)) fabric.dispatchEvent(slot, "topLayout", { layout: { x: 0, y: 0, width: 400, height: 40 } });
    await nextCommit();
    expect(spacers()).toEqual([0, 94 * 40]);
    // New items: none measured, so back to the 20 dp estimate, not the departed rows' 40.
    setList(Array.from({ length: 100 }, (_, i) => `new ${i}`));
    await nextCommit();
    expect(spacers()).toEqual([0, 94 * 20]);
  });

  it("follows changes to its items, and calls onEndReached once per length", async () => {
    const [list, setList] = createSignal(items(20));
    let reached = 0;
    await mount(() => (
      <List testID="list" each={list()} itemHeight={50} overscan={0} onEndReached={() => reached++} onEndReachedThreshold={100}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    await scroll(300);
    expect(reached).toBe(0);
    await scroll(450);
    await scroll(460);
    expect(reached).toBe(1);
    setList(items(40));
    await nextCommit();
    expect(rows()).toEqual(items(20).slice(9));
    await scroll(1450);
    expect(reached).toBe(2);
    setList(["a", "b"]);
    await nextCommit();
    // Scrolled past the rows there are now: the rows at the end show, before native's scroll.
    expect(rows()).toEqual(["a", "b"]);
    await scroll(0);
    expect(rows()).toEqual(["a", "b"]);
  });

  it("scrolls to an item's offset", async () => {
    let handle!: ListHandle;
    await mount(() => (
      <List testID="list" each={items(100)} itemHeight={30} ref={(h) => (handle = h)}>
        {(item) => <Row item={item} />}
      </List>
    ));
    handle.scrollToIndex(10, true);
    handle.scrollToOffset(7);
    const tag = fabric.findByTestID(ROOT, "list").tag;
    expect(fabric.commands).toEqual([
      [tag, "scrollTo", [0, 300, true]],
      [tag, "scrollTo", [0, 7, false]],
    ]);
  });

  it("takes RN's object forms, animated by default, with viewPosition and viewOffset", async () => {
    let handle!: ListHandle;
    await mount(() => (
      <List testID="list" each={items(100)} itemHeight={30} ref={(h) => (handle = h)}>
        {(item) => <Row item={item} />}
      </List>
    ));
    const list = fabric.findByTestID(ROOT, "list");
    fabric.dispatchEvent(list, "topLayout", { layout: { x: 0, y: 0, width: 300, height: 600 } });
    await nextCommit();
    handle.scrollToIndex({ index: 10 });
    handle.scrollToIndex({ index: 10, viewPosition: 0.5, animated: false }); // centered: 300 - (600 - 30) / 2
    handle.scrollToIndex({ index: 10, viewOffset: 20 });
    handle.scrollToIndex({ index: 0, viewPosition: 1 }); // never above the top
    handle.scrollToOffset({ offset: 7 });
    handle.scrollToEnd({});
    expect(fabric.commands).toEqual([
      [list.tag, "scrollTo", [0, 300, true]],
      [list.tag, "scrollTo", [0, 15, false]],
      [list.tag, "scrollTo", [0, 280, true]],
      [list.tag, "scrollTo", [0, 0, true]],
      [list.tag, "scrollTo", [0, 7, true]],
      [list.tag, "scrollToEnd", [true]],
    ]);
  });
});

async function scrollX(x: number) {
  fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topScroll", { contentOffset: { x, y: 0 } });
  await nextCommit();
}

const parentOf = (node: FakeNode) => fabric.findAll(ROOT, (n) => n.children.includes(node))[0];
const contentOf = () => fabric.findByTestID(ROOT, "list").children[0]!;

describe("List layouts", () => {
  it("scrolls sideways when horizontal, with widths for spacers", async () => {
    let handle!: ListHandle;
    await mount(() => (
      <List testID="list" horizontal each={items(100)} itemHeight={100} overscan={0} ref={(h) => (handle = h)}>
        {(item) => <Row item={item} />}
      </List>
    ));
    expect(fabric.findByTestID(ROOT, "list").viewName).toBe("AndroidHorizontalScrollView");
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topLayout", { layout: { x: 0, y: 0, width: 300, height: 50 } });
    await nextCommit();
    // 0..300: rows 0..3 (row 3 starts at its edge).
    expect(rows()).toEqual(items(4));
    await scrollX(1000);
    expect(rows()).toEqual(items(14).slice(10));
    const content = contentOf();
    expect(content.children[0]!.props.width).toBe(1000);
    handle.scrollToIndex(20);
    expect(fabric.commands.at(-1)![2]).toEqual([2000, 0, false]);
  });

  it("lays items out in columns, a line per row", async () => {
    await mount(() => (
      <List testID="list" each={items(10)} numColumns={3} itemHeight={100} overscan={0}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(250);
    // Lines 0..2: items 0..8.
    expect(rows()).toEqual(items(9));
    await scroll(300);
    // Line 3 holds item 9 and two empty cells, transparent and untouchable.
    expect(rows()).toContain("item 9");
    const shown = (n: FakeNode | undefined): boolean => !n || (n.props.display !== "none" && shown(parentOf(n)));
    const empty = fabric.findAll(ROOT, (n) => n.props.opacity === 0 && n.props.pointerEvents === "none" && shown(n));
    expect(empty).toHaveLength(2);
  });

  it("is flipped when inverted", async () => {
    await mount(() => (
      <List testID="list" inverted each={items(5)} itemHeight={50}>
        {(item) => <Row item={item} />}
      </List>
    ));
    expect(fabric.findByTestID(ROOT, "list").props.transform).toEqual([{ scaleY: -1 }]);
    const row = fabric.findByTestID(ROOT, "row:item 0");
    expect(parentOf(row)!.props.transform).toEqual([{ scaleY: -1 }]);
  });

  it("has a header, a footer, separators, and an empty view, and its rows start after the header", async () => {
    const [list, setList] = createSignal(items(3));
    let handle!: ListHandle;
    await mount(() => (
      <List
        testID="list"
        each={list()}
        itemHeight={50}
        header={<View testID="header" />}
        footer={<View testID="footer" />}
        empty={<View testID="empty" />}
        separator={(i) => <View testID={`sep:${i()}`} />}
        ref={(h) => (handle = h)}
      >
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    const ids = () => fabric.findAll(ROOT, (n) => typeof n.props.testID === "string").map((n) => n.props.testID);
    expect(ids()).toEqual(["list", "header", "row:item 0", "sep:0", "row:item 1", "sep:1", "row:item 2", "footer"]);
    fabric.dispatchEvent(parentOf(fabric.findByTestID(ROOT, "header"))!, "topLayout", { layout: { x: 0, y: 0, width: 400, height: 120 } });
    await nextCommit();
    handle.scrollToIndex(2);
    expect(fabric.commands.at(-1)![2]).toEqual([0, 220, false]);
    setList([]);
    await nextCommit();
    expect(ids().filter((id) => !String(id).startsWith("row:") && !String(id).startsWith("sep:"))).toEqual(["list", "header", "empty", "footer"]);
    expect(rows()).toEqual([]);
  });
});

describe("List row types", () => {
  it("recycles rows only into rows of their type, and estimates each type by its own", async () => {
    const each = Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? `head ${i}` : `item ${i}`));
    const made = { head: 0, item: 0 };
    await mount(() => (
      <List testID="list" each={each} overscan={0} itemType={(x) => x.split(" ")[0]}>
        {(item) => {
          // A slot keeps its kind: read it once.
          const kind = untrack(item).split(" ")[0] as "head" | "item";
          made[kind]++;
          return <View testID={`row:${kind}`} accessibilityLabel={item()} />;
        }}
      </List>
    ));
    await layout(500);
    // Heads measure 20, items 60.
    const measureAll = async () => {
      for (const node of rowNodes()) {
        const height = node.props.testID === "row:head" ? 20 : 60;
        fabric.dispatchEvent(parentOf(node)!, "topLayout", { layout: { x: 0, y: 0, width: 400, height } });
      }
      await nextCommit();
    };
    await measureAll();
    const before = { ...made };
    for (let y = 0; y < 3000; y += 200) {
      await scroll(y);
      await measureAll();
    }
    // Scrolling through 3000 dp of rows made at most a few more of each kind.
    expect(made.head - before.head).toBeLessThan(4);
    expect(made.item - before.item).toBeLessThan(6);
    // Each row holds an item of its kind.
    for (const node of rowNodes()) {
      const slot = parentOf(node)!;
      if (slot.props.display === "none") continue;
      expect(String(node.props.accessibilityLabel).split(" ")[0]).toBe(String(node.props.testID).slice(4));
    }
  });
});

describe("List sticky headers", () => {
  it("draws the current sticky row over the list, pushed out by the next", async () => {
    await mount(() => (
      <List testID="list" each={items(100)} itemHeight={50} stickyHeaderIndices={[0, 10, 20]} style={{ flex: 1 }}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    const overlay = () => fabric.findAll(ROOT, (n) => n.props.position === "absolute")[0]!;
    fabric.dispatchEvent(overlay(), "topLayout", { layout: { x: 0, y: 0, width: 400, height: 50 } });
    await scroll(100);
    expect(overlay().props.display).toBe("flex");
    expect(overlay().children[0]!.props.testID).toBe("row:item 0");
    // Row 10 starts at 500: from 450 on it pushes row 0 up.
    await scroll(470);
    expect(overlay().props.transform).toEqual([{ translateY: -20 }]);
    await scroll(520);
    expect(overlay().children[0]!.props.testID).toBe("row:item 10");
    expect(overlay().props.transform).toEqual([{ translateY: 0 }]);
  });
});

describe("List maintainVisibleContentPosition", () => {
  it("keeps the first visible row in place when rows are added before it", async () => {
    const [list, setList] = createSignal(items(50));
    await mount(() => (
      <List testID="list" each={list()} itemHeight={50} maintainVisibleContentPosition>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    await scroll(1000);
    // Row 20 is at the top. Ten rows come before it: it's now at 1500.
    setList(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", ...items(50)]);
    await nextCommit();
    const tag = fabric.findByTestID(ROOT, "list").tag;
    expect(fabric.commands.at(-1)).toEqual([tag, "scrollTo", [0, 1500, false]]);
    expect(rows()[0]).toBe(rows().find((r) => r.startsWith("item"))!);
  });

  it("goes to the start instead, within autoscrollToTopThreshold of it", async () => {
    const [list, setList] = createSignal(items(50));
    await mount(() => (
      <List testID="list" each={list()} itemHeight={50} maintainVisibleContentPosition={{ autoscrollToTopThreshold: 30 }}>
        {(item) => <Row item={item} />}
      </List>
    ));
    await layout(500);
    await scroll(10);
    setList(["new", ...items(50)]);
    await nextCommit();
    expect(fabric.commands.at(-1)![2]).toEqual([0, 0, false]);
  });
});

describe("List viewability", () => {
  it("reports items that stay viewable for the minimum time, and those that stop being", async () => {
    vi.useFakeTimers();
    const calls: { viewable: number[]; changed: [number, boolean][] }[] = [];
    const onChange = ({ viewableItems, changed }: { viewableItems: ViewToken<string>[]; changed: ViewToken<string>[] }) =>
      calls.push({ viewable: viewableItems.map((t) => t.index), changed: changed.map((t) => [t.index, t.isViewable]) });
    dispose = render(
      () => (
        <List testID="list" each={items(100)} itemHeight={100} viewabilityConfig={{ itemVisiblePercentThreshold: 50 }} onViewableItemsChanged={onChange}>
          {(item) => <Row item={item} />}
        </List>
      ),
      ROOT,
    );
    await vi.advanceTimersByTimeAsync(0);
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topLayout", { layout: { x: 0, y: 0, width: 400, height: 300 } });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(300);
    expect(calls).toEqual([{ viewable: [0, 1, 2], changed: [[0, true], [1, true], [2, true]] }]);
    // 160..460: row 1 is 40 % on screen, rows 2 and 3 fully, row 4 60 %.
    fabric.dispatchEvent(fabric.findByTestID(ROOT, "list"), "topScroll", { contentOffset: { x: 0, y: 160 } });
    await vi.advanceTimersByTimeAsync(300);
    // At once: 0 and 1 stopped being viewable. Once 3 and 4 have been for 250 ms: those.
    expect(calls.slice(1)).toEqual([
      { viewable: [2], changed: [[0, false], [1, false]] },
      { viewable: [2, 3, 4], changed: [[3, true], [4, true]] },
    ]);
    vi.useRealTimers();
  });
});

describe("SectionList", () => {
  const sections = [
    { key: "a", title: "A", data: ["a1", "a2"] },
    { key: "b", title: "B", data: ["b1"] },
  ];

  it("renders each section's header, items and footer, with separators between items", async () => {
    await mount(() => (
      <SectionList
        testID="list"
        sections={sections}
        itemHeight={40}
        sectionHeader={(s) => <Text testID={`h:${s().title}`}>{s().title}</Text>}
        sectionFooter={(s) => <View testID={`f:${s().title}`} />}
        separator={(i, s) => <View testID={`sep:${s().title}${i()}`} />}
      >
        {(item, index, section) => <View testID={`row:${section().title}:${index()}:${item()}`} />}
      </SectionList>
    ));
    await layout(500);
    const ids = fabric.findAll(ROOT, (n) => typeof n.props.testID === "string").map((n) => n.props.testID);
    expect(ids).toEqual(["list", "h:A", "row:A:0:a1", "sep:A0", "row:A:1:a2", "f:A", "h:B", "row:B:0:b1", "f:B"]);
  });

  it("scrolls to a location, and sticks headers when asked", async () => {
    let handle!: import("@vipierozan99/solid-native-core").SectionListHandle;
    await mount(() => (
      <SectionList
        testID="list"
        sections={sections}
        itemHeight={40}
        stickySectionHeaders
        sectionHeader={(s) => <Text testID={`sticky:${s().title}`}>{s().title}</Text>}
        ref={(h) => (handle = h)}
      >
        {(item) => <View testID={`row:${item()}`} />}
      </SectionList>
    ));
    await layout(500);
    handle.scrollToLocation({ sectionIndex: 1, itemIndex: 0 });
    // h:A, a1, a2, h:B, then b1: index 4, at 160.
    expect(fabric.commands.at(-1)![2]).toEqual([0, 160, false]);
    await scroll(130);
    const overlay = fabric.findAll(ROOT, (n) => n.props.position === "absolute")[0]!;
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain("sticky:B");
    expect(overlay.props.display).toBe("flex");
  });
});

describe("List diagnostics", () => {
  it("warns when it's much bigger than the screen: it renders every row", async () => {
    allowDiagnostics("SN_LIST_NOT_VIRTUALIZED");
    resetDevWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      function Feed() {
        return (
          <List testID="list" each={items(100)} estimatedItemHeight={40}>
            {(item) => <Row item={item} />}
          </List>
        );
      }
      await mount(() => <Feed />);
      const capture = OBSERVE!.diagnostics.capture();
      // The test window is 800 tall: a 700 list is limited, a 4000 one grew to its rows.
      await layout(700);
      expect(capture.events).toEqual([]);
      await layout(4000);
      const events = capture.stop();
      expect(events).toMatchObject([{ code: "SN_LIST_NOT_VIRTUALIZED" }]);
      expect(events[0]!.message).toContain("A list is 4000 dp tall, more than the screen (800)");
      expect(events[0]!.ownerPath).toContain("<Feed>");
    } finally {
      warn.mockRestore();
    }
  });
});


describe("React Native's prop names", () => {
  it("warns of a FlatList name, naming List's", async () => {
    allowDiagnostics("SN_RN_PROP_NAME");
    resetDevWarnings();
    const capture = OBSERVE!.diagnostics.capture();
    const rnProps = { keyExtractor: (item: string) => item, ListEmptyComponent: <Text>none</Text> } as Record<string, unknown>;
    await mount(() => (
      <List each={[] as string[]} {...rnProps}>
        {(item) => <Text>{item()}</Text>}
      </List>
    ));
    const events = capture.stop().filter((e) => (e.code as string) === "SN_RN_PROP_NAME");
    expect(events.map((e) => e.message)).toEqual([expect.stringContaining("`key={(item, index) => …}`"), expect.stringContaining("`empty`")]);
  });

  it("warns of a SectionList name", async () => {
    allowDiagnostics("SN_RN_PROP_NAME");
    resetDevWarnings();
    const capture = OBSERVE!.diagnostics.capture();
    const rnProps = { renderSectionHeader: () => null } as Record<string, unknown>;
    await mount(() => (
      <SectionList sections={[{ title: "A", data: ["a"] }]} {...rnProps}>
        {(item) => <Text>{item()}</Text>}
      </SectionList>
    ));
    expect(capture.stop().filter((e) => (e.code as string) === "SN_RN_PROP_NAME")[0]!.message).toContain("`sectionHeader={(section) => …}`");
  });
});

describe("momentum events", () => {
  // Android's scroll view sends them only when its sendMomentumEvents prop is on; RN's
  // ScrollView turns it on when a handler is given.
  it("are asked of native when a List or ScrollView has a handler, and not otherwise", async () => {
    // In an object: createSignal(fn) would make a computed signal.
    const [handler, setHandler] = createSignal<{ end?: () => void }>({ end: () => {} });
    await mount(() => (
      <View>
        <List testID="list" each={items(3)} itemHeight={20} onMomentumScrollEnd={handler().end}>
          {(item) => <Row item={item} />}
        </List>
        <ScrollView testID="plain" />
      </View>
    ));
    expect(fabric.findByTestID(ROOT, "list").props.sendMomentumEvents).toBe(true);
    expect(fabric.findByTestID(ROOT, "plain").props.sendMomentumEvents).toBe(false);
    setHandler({});
    await nextCommit();
    expect(fabric.findByTestID(ROOT, "list").props.sendMomentumEvents).toBe(false);
  });
});
