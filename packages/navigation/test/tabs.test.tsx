import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { BackHandler, FakeFabric, type FakeNode } from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { Text } from "@vipierozan99/solid-native-core";
import { matchPath, Stack, Tabs, useNavigation, useTabs, type LinkingConfig, type Navigation, type TabsNavigation } from "@vipierozan99/solid-native-navigation";

const ROOT = 41;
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

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await settle();
}
const settle = () => vi.advanceTimersByTimeAsync(0);

type TabNames = { home: undefined; inbox: undefined; settings: undefined };
type InboxRoutes = { list: undefined; message: { id: number } };
let tabs: TabsNavigation<TabNames>;
let inbox: Navigation<InboxRoutes>;
let mounts: Record<string, number>;

const Home = () => {
  tabs = useTabs<TabNames>();
  mounts.home = (mounts.home ?? 0) + 1;
  return <Text testID="home">Home</Text>;
};
const Settings = () => {
  mounts.settings = (mounts.settings ?? 0) + 1;
  return <Text testID="settings">Settings</Text>;
};
const List = () => {
  inbox = useNavigation<InboxRoutes>();
  return <Text testID="list">List</Text>;
};
const Message = (props: { params: { id: number } }) => <Text testID={`message-${props.params.id}`}>Message</Text>;

const InboxStack = (props: { linking?: LinkingConfig<InboxRoutes> }) => (
  <Stack<InboxRoutes>
    initial="list"
    linking={props.linking}
    screens={{ list: { component: List }, message: { component: Message } }}
  />
);

const host = () => fabric.findAll(ROOT, (n) => n.viewName === "RNSTabsHostAndroid")[0]!;
const tabScreens = () => fabric.findAll(ROOT, (n) => n.viewName === "RNSTabsScreenAndroid");
const stackScreens = () => fabric.findAll(ROOT, (n) => n.viewName === "RNSScreen");
const has = (testID: string) => fabric.findAll(ROOT, (n) => n.props.testID === testID).length > 0;

/** Native's report of a selection: the new state, one provenance further. */
let provenance = 0;
function nativeSelects(key: string, isRepeated = false) {
  fabric.dispatchEvent(host() as FakeNode, "topTabSelected", {
    selectedScreenKey: key,
    provenance: ++provenance,
    isRepeated,
    hasTriggeredSpecialEffect: false,
    actionOrigin: "user",
  });
}

beforeEach(() => {
  mounts = {};
  provenance = 0;
});

const app = (linking?: LinkingConfig<TabNames>, inboxLinking?: LinkingConfig<InboxRoutes>) => () => (
  <Tabs<TabNames>
    linking={linking}
    screenOptions={{ tabBarActiveTintColor: "red" }}
    screens={{
      home: { component: Home, options: { title: "Home", icon: { drawable: "ic_home" }, badge: "3" } },
      inbox: { component: () => <InboxStack linking={inboxLinking} />, options: { title: "Inbox" } },
      settings: { component: Settings, options: { title: "Settings", tabBarItemTestID: "tab-settings" } },
    }}
  />
);

describe("Tabs", () => {
  it("renders the native tabs host with one screen per tab, and mounts only the selected tab's content", async () => {
    await mount(app());
    expect(host().props).toMatchObject({ navStateRequest: { selectedScreenKey: "home", baseProvenance: 0 }, onTabSelected: true });
    expect(tabScreens().map((s) => s.props.screenKey)).toEqual(["home", "inbox", "settings"]);
    expect(tabScreens()[0]!.props).toMatchObject({ title: "Home", badgeValue: "3", drawableIconResourceName: "ic_home" });
    expect(tabScreens()[0]!.props.standardAppearance).toMatchObject({ selected: { tabBarItemTitleFontColor: 0xffff0000 | 0 } });
    expect(tabScreens()[2]!.props.tabBarItemTestID).toBe("tab-settings");
    expect(has("home")).toBe(true);
    expect(has("settings")).toBe(false);
  });

  it("follows native's selection, keeps visited tabs mounted, and asks native from JS with the last provenance", async () => {
    await mount(app());
    nativeSelects("settings");
    await settle();
    expect(tabs.selected()).toBe("settings");
    expect(has("settings")).toBe(true);
    expect(has("home")).toBe(true);

    tabs.select("home");
    await settle();
    expect(host().props.navStateRequest).toEqual({ selectedScreenKey: "home", baseProvenance: 1 });
    nativeSelects("home");
    nativeSelects("settings");
    await settle();
    expect(mounts).toEqual({ home: 1, settings: 1 });
  });

  it("goes back to the first tab on Android's Back, after the stack in the tab has popped", async () => {
    await mount(app());
    nativeSelects("inbox");
    await settle();
    inbox.push("message", { id: 1 });
    await settle();
    expect(BackHandler.press()).toBe(true);
    await settle();
    expect(stackScreens()).toHaveLength(1);
    expect(tabs.selected()).toBe("inbox");
    expect(BackHandler.press()).toBe(true);
    await settle();
    expect(tabs.selected()).toBe("home");
    expect(BackHandler.press()).toBe(false);
  });

  it("pops the stack in a tab to its first screen when the selected tab is tapped again", async () => {
    await mount(app());
    nativeSelects("inbox");
    await settle();
    inbox.push("message", { id: 1 });
    inbox.push("message", { id: 2 });
    await settle();
    nativeSelects("inbox", true);
    await settle();
    expect(stackScreens()).toHaveLength(1);
  });
});

describe("Deep links", () => {
  it("matches paths, params, parse functions and queries, longest pattern first", () => {
    const screens = { home: "", list: "inbox", message: { path: "inbox/:id", parse: { id: Number } } };
    expect(matchPath("", screens)).toEqual({ name: "home", params: undefined, rest: "" });
    expect(matchPath("inbox", screens)).toEqual({ name: "list", params: undefined, rest: "" });
    expect(matchPath("inbox/7?from=mail", screens)).toEqual({ name: "message", params: { id: 7, from: "mail" }, rest: "" });
    expect(matchPath("inbox/7/attachments/2", screens)).toEqual({ name: "message", params: { id: 7 }, rest: "attachments/2" });
    expect(matchPath("nowhere", screens)).toBeNull();
  });

  it("opens the app's initial URL deep: the tab, then the screen in its stack, without animating", async () => {
    await mount(
      app(
        { prefixes: ["myapp://"], screens: { home: "home", inbox: "inbox", settings: "settings" }, getInitialURL: () => "myapp://inbox/message/4", subscribe: () => () => {} },
        { screens: { list: "", message: { path: "message/:id", parse: { id: Number } } } },
      ),
    );
    await settle();
    expect(host().props.navStateRequest).toMatchObject({ selectedScreenKey: "inbox" });
    expect(has("message-4")).toBe(true);
    const [list, message] = stackScreens();
    expect(list).toBeTruthy();
    expect(message!.props.stackAnimation).toBe("none");
    fabric.dispatchEvent(message!, "topAppear");
    await settle();
    expect(stackScreens()[1]!.props.stackAnimation).toBe("default");
  });

  it("follows URLs sent while running: pushes a new screen, goes back to one already in the stack", async () => {
    let send!: (url: string) => void;
    await mount(
      app(
        { prefixes: ["myapp://"], screens: { home: "home", inbox: "inbox" }, getInitialURL: async () => null, subscribe: (l) => ((send = l), () => {}) },
        { screens: { list: "", message: { path: "message/:id", parse: { id: Number } } } },
      ),
    );
    expect(tabs).toBeTruthy();
    send("myapp://inbox/message/1");
    await settle();
    send("myapp://inbox/message/2");
    await settle();
    expect(inbox.routes().map((r) => r.params)).toEqual([undefined, { id: 1 }, { id: 2 }]);
    expect(stackScreens()[2]!.props.stackAnimation).toBe("default");
    send("myapp://inbox/message/1");
    await settle();
    expect(inbox.routes().map((r) => r.params)).toEqual([undefined, { id: 1 }]);
    send("myapp://inbox");
    await settle();
    expect(inbox.routes()).toHaveLength(1);
    send("otherapp://inbox/message/9");
    await settle();
    expect(inbox.routes()).toHaveLength(1);
  });
});
