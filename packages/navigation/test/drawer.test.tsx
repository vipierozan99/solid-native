import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import {
  BackHandler,
  FakeFabric,
  type FakeNode,
} from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import {
  installTestUIThread,
  type TestUIThread,
} from "@vipierozan99/solid-native-animated/testing";
import { Text } from "@vipierozan99/solid-native-core";
import {
  Drawer,
  useDrawer,
  type DrawerNavigation,
} from "@vipierozan99/solid-native-navigation/drawer";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 61;
let fabric: FakeFabric;
let gh: FakeGestureHandler;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

// Drawer reads safe-area insets; these tests render it with no SafeAreaProvider.
beforeEach(() => allowDiagnostics("SN_NO_SAFE_AREA_PROVIDER"));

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

  it("gives screens params: initial, from navigate and setParams, in options, from links", async () => {
    type Params = { home: undefined; folder: { id: string; sort?: string } };
    let home!: DrawerNavigation<Params>;
    let folder!: DrawerNavigation<Params>;
    const renders: string[] = [];
    let send!: (url: string) => void;
    function Folder(props: { params: Params["folder"] }) {
      folder = useDrawer<Params>();
      renders.push("folder");
      return (
        <Text testID="folder">
          {`${props.params.id}:${props.params.sort ?? "-"}`}
        </Text>
      );
    }
    await mount(() => (
      <Drawer<Params>
        screens={{
          home: {
            component: () => {
              home = useDrawer<Params>();
              return <Text testID="home">Home</Text>;
            },
          },
          folder: {
            component: Folder,
            initialParams: { id: "all" },
            options: (p) => ({ title: `Folder ${p.id}` }),
          },
        }}
        linking={{
          prefixes: ["app://"],
          screens: { home: "", folder: "folder/:id" },
          getInitialURL: async () => null,
          subscribe: (listener) => {
            send = listener;
            return () => {};
          },
        }}
      />
    ));
    const raw = (node: FakeNode): string =>
      node.viewName === "RCTRawText"
        ? String(node.props.text)
        : node.children.map(raw).join("");
    const text = () => raw(fabric.findByTestID(ROOT, "folder"));
    const item = () => raw(fabric.findByTestID(ROOT, "drawer-item-folder"));
    expect(item()).toBe("Folder all");

    // From the drawer's list: the initial params.
    home.navigate("folder");
    await settle();
    expect(text()).toBe("all:-");
    expect(home.selected()).toBe("folder");

    // New params replace the old; the mounted screen follows them, not made again.
    home.navigate("folder", { id: "work" });
    await settle();
    expect(text()).toBe("work:-");
    expect(item()).toBe("Folder work");
    folder.setParams({ sort: "date" });
    await settle();
    expect(text()).toBe("work:date");
    expect(folder.params()).toEqual({ id: "work", sort: "date" });
    expect(renders).toEqual(["folder"]);

    // Navigating without params keeps them.
    folder.navigate("home");
    await settle();
    home.navigate("folder");
    await settle();
    expect(text()).toBe("work:date");

    // A link's params are the screen's.
    folder.navigate("home");
    await settle();
    send("app://folder/7");
    await settle();
    expect(home.selected()).toBe("folder");
    expect(text()).toBe("7:-");
  });
});
