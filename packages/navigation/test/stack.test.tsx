import { createSignal, OBSERVE, untrack, useContext } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { BackHandler, FakeFabric, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { nativeComponent, Pressable, SharedTransitionScopeContext, Text, View, type SharedTransitionScope } from "@vipierozan99/solid-native-core";
import { Stack, useNavigation, type Navigation } from "@vipierozan99/solid-native-navigation";

const ROOT = 31;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

let gh: FakeGestureHandler;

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
  await settle();
}
const settle = () => vi.advanceTimersByTimeAsync(0);

type AppRoutes = { home: undefined; detail: { id: number } };
let nav: Navigation<AppRoutes>;

function Home() {
  nav = useNavigation<AppRoutes>();
  return <Text testID="home">Home</Text>;
}
function Detail(props: { params: { id: number } }) {
  nav = useNavigation<AppRoutes>();
  return (
    <View testID={`detail-${props.params.id}`}>
      <Pressable testID={`rename-${props.params.id}`} onPress={() => nav.setOptions({ title: "Renamed" })}>
        <Text>Rename</Text>
      </Pressable>
    </View>
  );
}

const app = () => (
  <Stack<AppRoutes>
    initial="home"
    screenOptions={{ headerTintColor: "red" }}
    screens={{
      home: { component: Home, options: { title: "Home" } },
      detail: { component: Detail, options: (p) => ({ title: `Item ${p.id}`, headerStyle: { backgroundColor: "#00ff00" } }) },
    }}
  />
);

const screens = () => fabric.findAll(ROOT, (n) => n.viewName === "RNSScreen");
const header = (screen: FakeNode) => screen.children.find((n) => n.viewName === "RNSScreenStackHeaderConfig")!;

describe("Stack", () => {
  it("renders react-native-screens' composition: stack, screen, content wrapper, then the header config", async () => {
    await mount(app);
    const [stack] = fabric.root(ROOT)!;
    expect(stack!.viewName).toBe("RNSScreenStack");
    const [screen] = screens();
    expect(screen!.props).toMatchObject({ activityState: 2, stackPresentation: "push", screenId: expect.stringMatching(/^home-/), onDismissed: true, onHeaderBackButtonClicked: true, nativeBackButtonDismissalEnabled: false });
    expect(screen!.children.map((n) => n.viewName)).toEqual(["RNSScreenContentWrapper", "RNSScreenStackHeaderConfig"]);
    // Colors of the header's own props go to native as ints, like style colors.
    expect(header(screen!).props).toMatchObject({ title: "Home", hidden: false, color: 0xffff0000 | 0, titleColor: 0xffff0000 | 0 });
    expect(fabric.findByTestID(ROOT, "home")).toBeTruthy();
  });

  it("pushes and pops, keeping the screens below mounted", async () => {
    await mount(app);
    const home = fabric.findByTestID(ROOT, "home");
    nav.push("detail", { id: 1 });
    await settle();
    expect(screens()).toHaveLength(2);
    expect(header(screens()[1]!).props).toMatchObject({ title: "Item 1", backgroundColor: 0xff00ff00 | 0 });
    expect(fabric.findByTestID(ROOT, "home").tag).toBe(home.tag);
    expect(nav.canGoBack()).toBe(true);

    nav.push("detail", { id: 2 });
    await settle();
    expect(nav.routes().map((r) => r.name)).toEqual(["home", "detail", "detail"]);
    nav.pop();
    await settle();
    expect(screens()).toHaveLength(2);
    expect(() => fabric.findByTestID(ROOT, "detail-2")).toThrow();

    nav.pop(5);
    await settle();
    expect(screens()).toHaveLength(1);
  });

  it("updates a screen's options with setOptions", async () => {
    await mount(app);
    nav.push("detail", { id: 1 });
    await settle();
    gh.press(fabric.findByTestID(ROOT, "rename-1"));
    await settle();
    expect(header(screens()[1]!).props.title).toBe("Renamed");
    expect(header(screens()[0]!).props.title).toBe("Home");
  });

  it("follows native: a dismissed screen and the header's back button pop it", async () => {
    await mount(app);
    nav.push("detail", { id: 1 });
    nav.push("detail", { id: 2 });
    await settle();
    fabric.dispatchEvent(screens()[2]!, "topHeaderBackButtonClicked");
    await settle();
    expect(screens()).toHaveLength(2);
    // iOS's swipe back reports the screen it removed.
    fabric.dispatchEvent(screens()[1]!, "topDismissed", { dismissCount: 1 });
    await settle();
    expect(screens()).toHaveLength(1);
  });

  it("opens deep with a list of initial screens, bottom first", async () => {
    await mount(() => (
      <Stack<AppRoutes>
        initial={["home", { name: "detail", params: { id: 7 } }]}
        screens={{ home: { component: Home }, detail: { component: Detail, options: (p) => ({ title: `Item ${p.id}` }) } }}
      />
    ));
    expect(screens()).toHaveLength(2);
    expect(header(screens()[1]!).props.title).toBe("Item 7");
    expect(nav.routes().map((r) => r.name)).toEqual(["home", "detail"]);
    expect(BackHandler.press()).toBe(true);
    await settle();
    expect(screens()).toHaveLength(1);
    expect(fabric.findByTestID(ROOT, "home")).toBeTruthy();
  });

  it("pops on Android's Back while it can, then lets it through", async () => {
    await mount(app);
    nav.push("detail", { id: 1 });
    await settle();
    expect(BackHandler.press()).toBe(true);
    await settle();
    expect(screens()).toHaveLength(1);
    expect(BackHandler.press()).toBe(false);
  });

  it("replaces and pops to the top", async () => {
    await mount(app);
    nav.push("detail", { id: 1 });
    nav.replace("detail", { id: 2 });
    await settle();
    expect(nav.routes().map((r) => r.params)).toEqual([undefined, { id: 2 }]);
    nav.push("detail", { id: 3 });
    nav.popToTop();
    await settle();
    expect(screens()).toHaveLength(1);
  });
});

describe("Stack header views", () => {
  it("puts headerLeft, headerTitle and headerRight in the header as its subviews, tinted, and swaps one when its function changes", async () => {
    let made = 0;
    const tints: (string | undefined)[] = [];
    await mount(() => (
      <Stack<{ home: undefined }>
        initial="home"
        screenOptions={{ headerTintColor: "red" }}
        screens={{
          home: {
            component: Home,
            options: {
              title: "Inbox",
              headerLeft: () => <View testID="menu" />,
              headerTitle: (p) => <Text testID="custom-title">{p.children}</Text>,
              headerRight: (p) => {
                made++;
                tints.push(p.tintColor);
                return <View testID="add" />;
              },
            },
          },
        }}
      />
    ));
    const config = header(screens()[0]!);
    expect(config.children.map((n) => [n.viewName, n.props.type])).toEqual([
      ["RNSScreenStackHeaderSubview", "left"],
      ["RNSScreenStackHeaderSubview", "center"],
      ["RNSScreenStackHeaderSubview", "right"],
    ]);
    expect(config.children[2]!.children[0]!.props.testID).toBe("add");
    expect(JSON.stringify(fabric.toJSON(ROOT))).toContain("Inbox");
    expect(tints).toEqual(["red"]);
    // Another option changing leaves the views alone; a new headerRight makes it again.
    nav.setOptions({ title: "Mail" });
    await settle();
    expect(made).toBe(1);
    nav.setOptions({ headerRight: () => <View testID="edit" /> });
    await settle();
    expect(header(screens()[0]!).children[2]!.children[0]!.props.testID).toBe("edit");
  });

  it("takes a string headerTitle as the title", async () => {
    await mount(() => <Stack<{ home: undefined }> initial="home" screens={{ home: { component: Home, options: { title: "A", headerTitle: "B" } } }} />);
    expect(header(screens()[0]!).props.title).toBe("B");
    expect(header(screens()[0]!).children).toEqual([]);
  });

  it("has a search bar, with its events and commands", async () => {
    const typed: string[] = [];
    let search!: import("@vipierozan99/solid-native-navigation").SearchBarHandle;
    await mount(() => (
      <Stack<{ home: undefined }>
        initial="home"
        screens={{
          home: {
            component: Home,
            options: {
              headerSearchBarOptions: {
                placeholder: "Search",
                textColor: "blue",
                onChangeText: (e) => typed.push((e.nativeEvent as { text: string }).text),
                ref: (h) => (search = h),
              },
            },
          },
        }}
      />
    ));
    const subview = header(screens()[0]!).children[0]!;
    expect(subview.props.type).toBe("searchBar");
    const bar = subview.children[0]!;
    expect(bar.viewName).toBe("RNSSearchBar");
    expect(bar.props).toMatchObject({ placeholder: "Search", textColor: 0xff0000ff | 0, obscureBackground: "undefined" });
    fabric.dispatchEvent(bar, "topChangeText", { text: "sol" });
    expect(typed).toEqual(["sol"]);
    search.setText("solid");
    expect(fabric.commands.at(-1)).toEqual([bar.tag, "setText", ["solid"]]);
  });
});

describe("nativeComponent", () => {
  it("scopes shared transition tags to a screen and the other screen of the latest push or pop", async () => {
    const scopes: Record<string, SharedTransitionScope> = {};
    const Scoped = (props: { params?: { id: number } }) => {
      nav = useNavigation<AppRoutes>();
      const params = untrack(() => props.params);
      scopes[params ? `detail-${params.id}` : "home"] = useContext(SharedTransitionScopeContext)!;
      return <View />;
    };
    await mount(() => (
      <Stack<AppRoutes> initial="home" screens={{ home: { component: Scoped }, detail: { component: Scoped } }} />
    ));
    nav.push("detail", { id: 1 });
    await settle();
    nav.push("detail", { id: 2 });
    await settle();
    const [home, one, two] = [scopes.home!, scopes["detail-1"]!, scopes["detail-2"]!];
    const matches = (a: SharedTransitionScope, b: SharedTransitionScope) => a.group === b.group && a.group.matches(a.key, b.key);
    expect(matches(two, one)).toBe(true);
    expect(matches(two, home)).toBe(false);
    expect(matches(home, home)).toBe(true);

    nav.popToTop();
    await settle();
    expect(matches(home, two)).toBe(true);
    expect(matches(home, one)).toBe(false);
  });

  it("creates the named component, converts its declared color props and calls direct events", async () => {
    const Blur = nativeComponent<{ blurAmount?: number; overlayColor?: string; onBlurEnd?: () => void }>("BlurView", { colors: ["overlayColor"] });
    const onBlurEnd = vi.fn();
    await mount(() => <Blur testID="blur" blurAmount={3} overlayColor="blue" style={{ flex: 1 }} onBlurEnd={onBlurEnd} />);
    const node = fabric.findByTestID(ROOT, "blur");
    expect(node.viewName).toBe("BlurView");
    expect(node.props).toMatchObject({ blurAmount: 3, overlayColor: 0xff0000ff | 0, flex: 1, onBlurEnd: true });
    fabric.dispatchEvent(node, "topBlurEnd");
    expect(onBlurEnd).toHaveBeenCalledOnce();
  });

  it("reads its screens and initial route once, without warning when they're reactive props", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const [first] = createSignal<"home" | "detail">("home");
    const capture = OBSERVE!.diagnostics.capture();
    await mount(() => (
      <Stack<AppRoutes>
        initial={first() === "home" ? "home" : ["home", { name: "detail", params: { id: 1 } }]}
        screens={{ home: { component: Home }, detail: { component: Detail } }}
      />
    ));
    expect(capture.stop().filter((e) => e.code === "STRICT_READ_UNTRACKED")).toEqual([]);
    expect(fabric.findByTestID(ROOT, "home")).toBeDefined();
  });
});
