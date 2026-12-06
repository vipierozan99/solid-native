import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit, type FakeNode } from "@solid-native/renderer/testing";
import { List, View, type ListHandle } from "@solid-native/core";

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
    expect(rows()).toEqual([]);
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
});
