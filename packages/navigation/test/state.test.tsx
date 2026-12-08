import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric } from "@vipierozan99/solid-native-renderer/testing";
import { FakeGestureHandler } from "@vipierozan99/solid-native-gestures/testing";
import { installTestUIThread } from "@vipierozan99/solid-native-animated/testing";
import { Text } from "@vipierozan99/solid-native-core";
import { NavigationContainer, Stack, Tabs, useNavigation, useTabs, type Navigation, type NavigationState, type TabsNavigation } from "@vipierozan99/solid-native-navigation";
import { Drawer, useDrawer, type DrawerNavigation } from "@vipierozan99/solid-native-navigation/drawer";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 51;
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
  dispose?.();
  dispose = render(app as never, ROOT);
  await settle();
}
const has = (testID: string) => fabric.findAll(ROOT, (n) => n.props.testID === testID).length > 0;

type TabNames = { home: undefined; inbox: undefined };
type InboxRoutes = { list: undefined; message: { id: number } };
let tabs: TabsNavigation<TabNames>;
let inbox: Navigation<InboxRoutes>;

const Home = () => {
  tabs = useTabs<TabNames>();
  return <Text testID="home">Home</Text>;
};
const List = () => {
  inbox = useNavigation<InboxRoutes>();
  return <Text testID="list">List</Text>;
};
const Message = (props: { params: { id: number } }) => <Text testID={`message-${props.params.id}`}>Message</Text>;
const InboxStack = () => <Stack<InboxRoutes> initial="list" screens={{ list: { component: List }, message: { component: Message } }} />;

function App(props: { initialState?: NavigationState; onStateChange?: (state: NavigationState | undefined) => void }) {
  return (
    <NavigationContainer initialState={props.initialState} onStateChange={props.onStateChange}>
      <Tabs<TabNames> screens={{ home: { component: Home }, inbox: { component: InboxStack } }} />
    </NavigationContainer>
  );
}

const SAVED: NavigationState = {
  type: "tabs",
  selected: "inbox",
  routes: [{ name: "home" }, { name: "inbox", state: { type: "stack", routes: [{ name: "list" }, { name: "message", params: { id: 1 } }] } }],
};

describe("NavigationContainer", () => {
  it("reports the whole tree as JSON on each change, nested navigators under their route; not the first state", async () => {
    const states: (NavigationState | undefined)[] = [];
    await mount(() => <App onStateChange={(state) => states.push(state)} />);
    expect(states).toEqual([]);
    tabs.select("inbox");
    await settle();
    expect(states.at(-1)).toEqual({
      type: "tabs",
      selected: "inbox",
      routes: [{ name: "home" }, { name: "inbox", state: { type: "stack", routes: [{ name: "list" }] } }],
    });
    inbox.push("message", { id: 1 });
    await settle();
    expect(states.at(-1)).toEqual(SAVED);
    expect(JSON.parse(JSON.stringify(states.at(-1)))).toEqual(SAVED);
    inbox.pop();
    await settle();
    expect(states.at(-1)).toMatchObject({ routes: [{ name: "home" }, { name: "inbox", state: { routes: [{ name: "list" }] } }] });
  });

  it("restores a saved tree: the selected tab, and the stack inside it", async () => {
    const states: (NavigationState | undefined)[] = [];
    await mount(() => <App initialState={SAVED} onStateChange={(state) => states.push(state)} />);
    expect(has("message-1")).toBe(true);
    expect(inbox.routes().map((r) => [r.name, r.params])).toEqual([
      ["list", undefined],
      ["message", { id: 1 }],
    ]);
    const host = fabric.findAll(ROOT, (n) => n.viewName === "RNSTabsHostAndroid")[0]!;
    expect(host.props.navStateRequest).toMatchObject({ selectedScreenKey: "inbox" });
    // Restoring isn't a change.
    expect(states).toEqual([]);
    // Back still pops the restored stack, then goes to the first tab.
    inbox.pop();
    await settle();
    expect(states.at(-1)).toMatchObject({ selected: "inbox", routes: [{ name: "home" }, { name: "inbox", state: { routes: [{ name: "list" }] } }] });
  });

  it("starts from `initial` where the saved state doesn't fit the screens (the app changed)", async () => {
    await mount(() => (
      <App
        initialState={{
          type: "tabs",
          selected: "inbox",
          routes: [{ name: "inbox", state: { type: "stack", routes: [{ name: "list" }, { name: "gone" }] } }],
        }}
      />
    ));
    // The tabs fit; the stack inside doesn't, so it starts from its first screen.
    expect(has("list")).toBe(true);
    expect(inbox.routes().map((r) => r.name)).toEqual(["list"]);

    await mount(() => <App initialState={{ type: "stack", routes: [{ name: "home" }] }} />);
    expect(has("home")).toBe(true);
    expect(has("list")).toBe(false);
  });

  it("saves and restores a drawer's selected screen and its params", async () => {
    allowDiagnostics("SN_NO_SAFE_AREA_PROVIDER");
    installTestUIThread();
    type Routes = { feed: undefined; profile: { user: string } };
    let drawer: DrawerNavigation<Routes>;
    const Feed = () => {
      drawer = useDrawer<Routes>();
      return <Text testID="feed">Feed</Text>;
    };
    const Profile = (props: { params: { user: string } }) => <Text testID={`profile-${props.params.user}`}>Profile</Text>;
    const states: (NavigationState | undefined)[] = [];
    const app = (initialState?: NavigationState) => () => (
      <NavigationContainer initialState={initialState} onStateChange={(state) => states.push(state)}>
        <Drawer<Routes> screens={{ feed: { component: Feed }, profile: { component: Profile, initialParams: { user: "me" } } }} />
      </NavigationContainer>
    );
    await mount(app());
    drawer!.navigate("profile", { user: "ada" });
    await settle();
    const saved = states.at(-1)!;
    expect(saved).toEqual({ type: "drawer", selected: "profile", routes: [{ name: "feed" }, { name: "profile", params: { user: "ada" } }] });

    await mount(app(JSON.parse(JSON.stringify(saved))));
    expect(has("profile-ada")).toBe(true);
    expect(drawer!.selected()).toBe("profile");
  });

  it("outside a container, navigators save nothing and work as before", async () => {
    await mount(() => <Tabs<TabNames> screens={{ home: { component: Home }, inbox: { component: InboxStack } }} />);
    tabs.select("inbox");
    await settle();
    inbox.push("message", { id: 2 });
    await settle();
    expect(has("message-2")).toBe(true);
  });
});
