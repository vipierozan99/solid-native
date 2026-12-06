import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@solid-native/renderer";
import {
  BackHandler,
  FakeFabric,
  type FakeNode,
} from "@solid-native/renderer/testing";
import { FakeGestureHandler } from "@solid-native/gestures/testing";
import {
  installTestUIThread,
  type TestUIThread,
} from "@solid-native/animated/testing";
import { Text } from "@solid-native/core";
import {
  Drawer,
  useDrawer,
  type DrawerNavigation,
} from "@solid-native/navigation/drawer";

const ROOT = 61;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  fabric = new FakeFabric().install();
  gh = new FakeGestureHandler(fabric).install();
  ui = installTestUIThread();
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

type Routes = { home: undefined; settings: undefined };
let nav: DrawerNavigation<Routes>;
function Home() {
  nav = useDrawer<Routes>();
  return <Text testID="home">Home</Text>;
}
function Settings() {
  return <Text testID="settings">Settings</Text>;
}

const app = (changes?: boolean[]) => () => (
  <Drawer<Routes>
    testID="drawer"
    screens={{
      home: { component: Home, options: { title: "Home" } },
      settings: { component: Settings, options: { title: "Settings" } },
    }}
    drawerStyle={{ width: 300 }}
    onOpenChange={(open) => changes?.push(open)}
  />
);

/** The last translateX the UI thread gave the node. */
function translateX(node: FakeNode): number | undefined {
  let value: number | undefined;
  for (const batch of ui.applied) {
    for (const update of batch.updates) {
      const t =
        update.tag === node.tag
          ? (update.props.transform as { translateX?: number }[] | undefined)
          : undefined;
      if (t) value = t[0]!.translateX;
    }
  }
  return value;
}

const panel = () => fabric.findByTestID(ROOT, "drawer-drawer");
const shown = (testID: string) => {
  let node: FakeNode | undefined = fabric.findByTestID(ROOT, testID);
  while (node) {
    if (node.props.display === "none") return false;
    node = fabric.findAll(ROOT, (n) => n.children.includes(node!))[0];
  }
  return true;
};

describe("Drawer", () => {
  it("starts closed, off screen, with the first screen; mounts others when shown", async () => {
    await mount(app());
    ui.frames();
    expect(translateX(panel())).toBe(-300);
    expect(shown("home")).toBe(true);
    expect(() => fabric.findByTestID(ROOT, "settings")).toThrow();
    expect(
      fabric.findByTestID(ROOT, "drawer-overlay").props.pointerEvents,
    ).toBe("none");
  });

  it("opens and closes from JS, and tells JS when it's settled", async () => {
    const changes: boolean[] = [];
    await mount(app(changes));
    nav.open();
    await settle();
    ui.frames(200);
    await settle();
    expect(translateX(panel())).toBeCloseTo(0, 0);
    expect(nav.isOpen()).toBe(true);
    expect(
      fabric.findByTestID(ROOT, "drawer-overlay").props.pointerEvents,
    ).toBe("auto");
    nav.toggle();
    await settle();
    ui.frames(200);
    await settle();
    expect(translateX(panel())).toBeCloseTo(-300, 0);
    expect(changes).toEqual([true, false]);
  });

  it("navigates from its default content, closing", async () => {
    await mount(app());
    nav.open();
    await settle();
    ui.frames(200);
    await settle();
    gh.press(fabric.findByTestID(ROOT, "drawer-item-settings"));
    await settle();
    ui.frames(200);
    await settle();
    expect(shown("settings")).toBe(true);
    expect(shown("home")).toBe(false);
    expect(nav.selected()).toBe("settings");
    expect(nav.isOpen()).toBe(false);
  });

  it("closes on Android's Back while open, then lets it through", async () => {
    await mount(app());
    nav.open();
    await settle();
    ui.frames(200);
    await settle();
    expect(BackHandler.press()).toBe(true);
    await settle();
    ui.frames(200);
    await settle();
    expect(nav.isOpen()).toBe(false);
    expect(BackHandler.press()).toBe(false);
  });
});
