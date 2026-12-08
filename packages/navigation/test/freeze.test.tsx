import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { Text } from "@vipierozan99/solid-native-core";
import { Stack, Tabs, useNavigation, useTabs, type Navigation, type TabsNavigation } from "@vipierozan99/solid-native-navigation";

const ROOT = 61;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  new FakeGestureHandler(fabric).install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);
async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await settle();
}
const text = (testID: string) => {
  const [node] = fabric.findAll(ROOT, (n) => n.props.testID === testID);
  return node && collect(node);
};
const collect = (node: FakeNode): string => (node.viewName === "RCTRawText" ? String(node.props.text) : node.children.map(collect).join(""));

const [count, setCount] = createSignal(0);

describe("freezeOnBlur", () => {
  type Routes = { list: undefined; detail: undefined; sheet: undefined };
  let nav: Navigation<Routes>;
  const List = () => {
    nav = useNavigation<Routes>();
    return <Text testID="list-count">{`count ${count()}`}</Text>;
  };
  const Detail = () => <Text testID="detail-count">{`count ${count()}`}</Text>;
  const screens = () => fabric.findAll(ROOT, (n) => n.viewName === "RNSScreen");
  const appear = (index: number) => fabric.dispatchEvent(screens()[index]!, "topAppear");

  it("a stack's covered screen waits until it's on top again; the top one updates", async () => {
    setCount(0);
    await mount(() => (
      <Stack<Routes>
        initial="list"
        screenOptions={{ freezeOnBlur: true }}
        screens={{ list: { component: List }, detail: { component: Detail }, sheet: { component: Detail, options: { presentation: "transparentModal" } } }}
      />
    ));
    nav.push("detail");
    await settle();
    // While the push runs, both show: nothing freezes yet.
    setCount(1);
    await settle();
    expect(text("list-count")).toBe("count 1");
    appear(1);
    setCount(2);
    await settle();
    expect(text("detail-count")).toBe("count 2");
    expect(text("list-count")).toBe("count 1");
    // Back on top: what waited goes out with the pop.
    nav.pop();
    await settle();
    expect(text("list-count")).toBe("count 2");
  });

  it("doesn't freeze a screen under a transparent modal: it shows", async () => {
    setCount(0);
    await mount(() => (
      <Stack<Routes>
        initial="list"
        screenOptions={{ freezeOnBlur: true }}
        screens={{ list: { component: List }, detail: { component: Detail }, sheet: { component: Detail, options: { presentation: "transparentModal" } } }}
      />
    ));
    nav.push("sheet");
    await settle();
    appear(1);
    setCount(3);
    await settle();
    expect(text("list-count")).toBe("count 3");
  });

  it("is off by default", async () => {
    setCount(0);
    await mount(() => <Stack<Routes> initial="list" screens={{ list: { component: List }, detail: { component: Detail }, sheet: { component: Detail } }} />);
    nav.push("detail");
    await settle();
    appear(1);
    setCount(4);
    await settle();
    expect(text("list-count")).toBe("count 4");
  });

  it("freezes a tab that isn't selected, and sends its changes when it's selected", async () => {
    setCount(0);
    type TabNames = { home: undefined; other: undefined };
    let tabs!: TabsNavigation<TabNames>;
    const Home = () => {
      tabs = useTabs<TabNames>();
      return <Text testID="home-count">{`count ${count()}`}</Text>;
    };
    const Other = () => <Text testID="other-count">{`count ${count()}`}</Text>;
    await mount(() => (
      <Tabs<TabNames> lazy={false} screenOptions={{ freezeOnBlur: true }} screens={{ home: { component: Home }, other: { component: Other } }} />
    ));
    setCount(5);
    await settle();
    expect(text("home-count")).toBe("count 5");
    expect(text("other-count")).toBe("count 0");
    tabs.select("other");
    await settle();
    expect(text("other-count")).toBe("count 5");
  });
});
