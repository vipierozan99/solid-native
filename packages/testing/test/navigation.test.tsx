import { createMemo, createSignal, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { Pressable, SafeAreaProvider, Text } from "@vipierozan99/solid-native-core";
import { NavigationContainer, Stack, Tabs, useNavigation, useTabs } from "@vipierozan99/solid-native-navigation";
import { Drawer, useDrawer } from "@vipierozan99/solid-native-navigation/drawer";
import { act, allowDiagnostics, fireEvent, native, render, screen, waitFor } from "@vipierozan99/solid-native-testing";

type Routes = { list: undefined; item: { id: number } };

function List() {
  const nav = useNavigation<Routes>();
  return (
    <Pressable onPress={() => nav.push("item", { id: 7 })}>
      <Text>Open 7</Text>
    </Pressable>
  );
}
function Item(props: { params: { id: number } }) {
  return <Text>{`Item ${props.params.id}`}</Text>;
}
const stack = () => <Stack<Routes> initial="list" screens={{ list: { component: List }, item: { component: Item } }} />;

describe("testing an app's navigation", () => {
  it("pushes, leaves the covered screen out of queries, and pops on Back", () => {
    render(stack);
    fireEvent.press(screen.getByText("Open 7"));
    expect(screen.getByText("Item 7")).toBeTruthy();
    // Under the top screen: detached from the window on device, so not found.
    expect(screen.queryByText("Open 7")).toBeNull();
    expect(screen.getByText("Open 7", { includeHiddenElements: true })).toBeTruthy();

    expect(native.pressBack()).toBe(true);
    expect(screen.queryByText("Item 7")).toBeNull();
    expect(screen.getByText("Open 7")).toBeTruthy();
    expect(native.pressBack()).toBe(false);
  });

  type TabNames = { home: undefined; inbox: undefined };
  function Home() {
    const tabs = useTabs<TabNames>();
    return (
      <Pressable onPress={() => tabs.select("inbox")}>
        <Text>To inbox</Text>
      </Pressable>
    );
  }
  const tabs = () => (
    <Tabs<TabNames>
      screens={{
        home: { component: Home, options: { title: "Home" } },
        inbox: { component: stack, options: { title: "Inbox", tabBarItemTestID: "inbox-tab" } },
      }}
    />
  );

  it("taps tab items by testID or title, and leaves unselected tabs out of queries", () => {
    render(tabs);
    native.pressTab("inbox-tab");
    expect(screen.queryByText("To inbox")).toBeNull();
    fireEvent.press(screen.getByText("Open 7"));
    expect(screen.getByText("Item 7")).toBeTruthy();

    native.pressTab("Inbox"); // the selected tab again: its stack pops to the top
    expect(screen.getByText("Open 7")).toBeTruthy();

    native.pressTab("Home");
    expect(screen.getByText("To inbox")).toBeTruthy();
    expect(screen.queryByText("Open 7")).toBeNull();
  });

  it("selects from JS too, and Back goes to the first tab", () => {
    render(tabs);
    fireEvent.press(screen.getByText("To inbox"));
    expect(screen.getByText("Open 7")).toBeTruthy();
    expect(native.pressBack()).toBe(true);
    expect(screen.getByText("To inbox")).toBeTruthy();
  });

  it("says which tab items there are when one isn't found", () => {
    render(tabs);
    expect(() => native.pressTab("Settings")).toThrow(`no tab item with that testID or title. Tab items: "Home", "inbox-tab".`);
  });

  it("opens on the URL the app started with, and follows a link while it runs", async () => {
    native.linking.initialURL = "myapp://item/3";
    render(() => (
      <Stack<Routes>
        initial="list"
        linking={{ prefixes: ["myapp://"], screens: { list: "", item: { path: "item/:id", parse: { id: Number } } } }}
        screens={{ list: { component: List }, item: { component: Item } }}
      />
    ));
    await waitFor(() => screen.getByText("Item 3"));
    native.openURL("myapp://item/9");
    await waitFor(() => screen.getByText("Item 9"));
    expect(native.pressBack()).toBe(true);
    expect(screen.getByText("Item 3")).toBeVisible();
    expect(native.pressBack()).toBe(true);
    expect(screen.getByText("Open 7")).toBeVisible();
  });

  it("navigate goes back to a screen already in the stack, else pushes; goBack pops", () => {
    type R = { a: undefined; b: { id: number } };
    let nav!: ReturnType<typeof useNavigation<R>>;
    const Screen = (name: string) => (props: { params?: { id: number } }) => {
      nav = useNavigation<R>();
      return <Text>{`${name}${props.params ? props.params.id : ""}`}</Text>;
    };
    render(() => <Stack<R> initial="a" screens={{ a: { component: Screen("a") }, b: { component: Screen("b") } }} />);
    act(() => nav.navigate("b", { id: 1 }));
    act(() => nav.navigate("b", { id: 2 }));
    expect(nav.routes().map((r) => r.name)).toEqual(["a", "b", "b"]);
    act(() => nav.navigate("b", { id: 1 }));
    expect(screen.getByText("b1")).toBeVisible();
    expect(nav.routes()).toHaveLength(2);
    act(() => nav.goBack());
    expect(screen.getByText("a")).toBeVisible();
    act(() => nav.goBack()); // nothing to go back to
    expect(screen.getByText("a")).toBeVisible();
  });

  it("goBack from a nested stack's first screen goes back in the stack around it", () => {
    let inner!: ReturnType<typeof useNavigation>;
    const Leaf = () => {
      inner = useNavigation();
      return <Text>Leaf</Text>;
    };
    const Nested = () => <Stack initial="leaf" screens={{ leaf: { component: Leaf } }} />;
    function Home() {
      const nav = useNavigation();
      return (
        <Pressable onPress={() => nav.push("nested")}>
          <Text>Home</Text>
        </Pressable>
      );
    }
    render(() => <Stack initial="home" screens={{ home: { component: Home }, nested: { component: Nested } }} />);
    fireEvent.press(screen.getByText("Home"));
    expect(screen.getByText("Leaf")).toBeVisible();
    act(() => inner.goBack());
    expect(screen.getByText("Home")).toBeVisible();
  });

  it("names the screens there are when one isn't", () => {
    let nav!: ReturnType<typeof useNavigation>;
    render(() => <Stack initial="list" screens={{ list: { component: () => ((nav = useNavigation()), (<Text>l</Text>)) }, item: { component: () => <Text>i</Text> } }} />);
    expect(() => act(() => nav.push("itme"))).toThrow('<Stack>: no screen named "itme" (its screens: list, item).');
  });

  it("setParams updates the screen's params and the options made from them", () => {
    type R = { counter: { count: number } };
    function Counter(props: { params: { count: number } }) {
      const nav = useNavigation<R>();
      return (
        <Pressable onPress={() => nav.setParams({ count: props.params.count + 1 })}>
          <Text>{`Count ${props.params.count}`}</Text>
        </Pressable>
      );
    }
    render(() => (
      <Stack<R>
        initial={{ name: "counter", params: { count: 0 } }}
        screens={{ counter: { component: Counter, options: ({ count }) => ({ title: `Counter ${count}` }) } }}
      />
    ));
    fireEvent.press(screen.getByText("Count 0"));
    fireEvent.press(screen.getByText("Count 1"));
    expect(screen.getByText("Count 2")).toBeVisible();
    expect(JSON.stringify(screen.toJSON())).toContain('"title":"Counter 2"'); // the header's
  });

  it("finds the drawer's items only while it's open, as a screen reader does; Back closes it", async () => {
    allowDiagnostics("SN_NO_SAFE_AREA_PROVIDER"); // the default drawer content reads the insets
    type R = { inbox: undefined; settings: undefined };
    let drawer!: ReturnType<typeof useDrawer<R>>;
    function Inbox() {
      drawer = useDrawer<R>();
      return <Text>Inbox body</Text>;
    }
    render(() => (
      <Drawer<R>
        screens={{
          inbox: { component: Inbox, options: { title: "Inbox" } },
          settings: { component: () => <Text>Settings body</Text>, options: { title: "Settings" } },
        }}
      />
    ));
    expect(screen.queryByText("Settings")).toBeNull();
    act(() => drawer.open());
    await waitFor(() => expect(screen.getByText("Settings")).toBeVisible());
    expect(screen.queryByText("Inbox body")).toBeNull(); // behind the open drawer
    expect(native.pressBack()).toBe(true);
    await waitFor(() => expect(screen.queryByText("Settings")).toBeNull());
    act(() => drawer.open());
    await waitFor(() => expect(drawer.isOpen()).toBe(true));
    fireEvent.press(screen.getByText("Settings"));
    await waitFor(() => expect(screen.getByText("Settings body")).toBeVisible());
  });

  it("a header view's tintColor follows the options, read as props.tintColor", () => {
    let nav!: ReturnType<typeof useNavigation>;
    function Home() {
      nav = useNavigation();
      nav.setOptions({
        headerTintColor: "white",
        headerRight: (header) => <Text style={{ color: header.tintColor }}>+</Text>,
      });
      return <Text>Home</Text>;
    }
    render(() => <Stack initial="home" screens={{ home: { component: Home } }} />);
    expect(screen.getByText("+")).toHaveStyle({ color: "white" });
    act(() => nav.setOptions({ headerTintColor: "red" }));
    expect(screen.getByText("+")).toHaveStyle({ color: "red" });
  });
});

describe("isFocused", () => {
  it("is false for a screen in an unselected tab, or under a screen its parent stack pushed", () => {
    let inner!: ReturnType<typeof useNavigation>;
    let outer!: ReturnType<typeof useNavigation>;
    let tabs!: ReturnType<typeof useTabs>;
    function List() {
      inner = useNavigation();
      return <Text>List</Text>;
    }
    function Feed() {
      tabs = useTabs();
      return <Stack initial="list" screens={{ list: { component: List } }} />;
    }
    function Root() {
      outer = useNavigation();
      return (
        <Tabs
          screens={{
            feed: { component: Feed, options: { title: "Feed" } },
            other: { component: () => <Text>Other</Text>, options: { title: "Other" } },
          }}
        />
      );
    }
    render(() => <Stack initial="root" screens={{ root: { component: Root }, modal: { component: () => <Text>Modal</Text> } }} />);
    expect(inner.isFocused()).toBe(true);
    act(() => tabs.select("other"));
    expect(inner.isFocused()).toBe(false);
    act(() => tabs.select("feed"));
    expect(inner.isFocused()).toBe(true);
    act(() => outer.push("modal"));
    expect(inner.isFocused()).toBe(false);
    expect(tabs.isFocused()).toBe(false);
  });
});

describe("useNavigation's errors", () => {
  it("says a call in a handler has no owner, not that there's no stack", () => {
    let error: unknown;
    function Home() {
      return (
        <Pressable
          onPress={() => {
            try {
              useNavigation();
            } catch (e) {
              error = e;
            }
          }}
        >
          <Text>Go</Text>
        </Pressable>
      );
    }
    render(() => <Stack initial="home" screens={{ home: { component: Home } }} />);
    fireEvent.press(screen.getByText("Go"));
    expect(String(error)).toContain("useNavigation was called with no owner (in an event handler");
    expect(() => useTabs()).toThrow("no owner");
  });
});

describe("handleBack", () => {
  it("is read at each Back press, so a screen can hold Back while it has unsaved edits", () => {
    const [guarded, setGuarded] = createSignal(false);
    let nav!: ReturnType<typeof useNavigation>;
    function Home() {
      nav = useNavigation();
      return <Text>Home</Text>;
    }
    render(() => (
      <Stack handleBack={!guarded()} initial="home" screens={{ home: { component: Home }, edit: { component: () => <Text>Edit</Text> } }} />
    ));
    act(() => nav.push("edit"));
    act(() => setGuarded(true));
    expect(native.pressBack()).toBe(false); // the stack lets it through: the app's own listener decides
    expect(nav.routes().map((r) => r.name)).toEqual(["home", "edit"]);
    act(() => setGuarded(false));
    expect(native.pressBack()).toBe(true);
    expect(nav.routes().map((r) => r.name)).toEqual(["home"]);
  });
});

describe("a navigator made again", () => {
  it("restores where the last one was, in a NavigationContainer (a drawer that's permanent on a wide screen)", () => {
    allowDiagnostics("SN_NO_SAFE_AREA_PROVIDER");
    const [width, setWidth] = createSignal(400);
    let drawer!: ReturnType<typeof useDrawer>;
    const Screen = (props: { name: string }) => {
      drawer = useDrawer();
      return <Text>{props.name}</Text>;
    };
    render(() => {
      const type = createMemo(() => (width() >= 768 ? ("permanent" as const) : ("front" as const)));
      return (
        <NavigationContainer>
          <Show when={type()} keyed>
            {(drawerType) => (
              <Drawer drawerType={drawerType} screens={{ inbox: { component: () => <Screen name="Inbox" /> }, sent: { component: () => <Screen name="Sent" /> } }} />
            )}
          </Show>
        </NavigationContainer>
      );
    });
    act(() => drawer.navigate("sent"));
    act(() => setWidth(1000));
    expect(screen.getByText("Sent")).toBeOnTheScreen();
    expect(drawer.selected()).toBe("sent");
  });
});

describe("a query for text a native bar draws", () => {
  it("says it's a tab item's title, and how to press it", () => {
    render(() => (
      <Tabs
        screens={{
          home: { component: () => <Text>Home page</Text>, options: { title: "Home" } },
          settings: { component: () => <Text>Settings page</Text>, options: { title: "Settings" } },
        }}
      />
    ));
    expect(() => screen.getByText("Settings")).toThrow('native.pressTab("Settings") selects it');
  });

  it("says it's a stack header's title", () => {
    render(() => <Stack initial="inbox" screens={{ inbox: { component: () => <Text>Mail</Text>, options: { title: "Inbox" } } }} />);
    expect(() => screen.getByText("Inbox")).toThrow("is a stack header's title");
  });
});

describe("a navigator written as React Navigation's", () => {
  it("says its screens are a prop, not <Stack.Screen> children", () => {
    allowDiagnostics("REACTIVITY_HALTED");
    // @ts-expect-error: the mistake this is about
    expect(() => render(() => <Stack initialRouteName="list" />)).toThrow("Screens are a prop, not children");
  });
});

describe("Stack's initial", () => {
  it("defaults to the first screen, as Tabs' and Drawer's do", () => {
    render(() => <Stack<Routes> screens={{ list: { component: List }, item: { component: Item } }} />);
    expect(screen.getByText("Open 7")).toBeOnTheScreen();
  });

  it("says when it names a screen that isn't there", () => {
    allowDiagnostics("REACTIVITY_HALTED");
    expect(() =>
      // @ts-expect-error: the mistake this is about
      render(() => <Stack<Routes> initial="lst" screens={{ list: { component: List }, item: { component: Item } }} />),
    ).toThrow('<Stack>: `initial` names "lst", which isn\'t in `screens` (list, item).');
  });
});

// Every option from a signal, as apps pass them: no navigator reads one untracked (Solid's dev
// build would warn, and the tests fail on it). As reactive-props.test.tsx for core.
describe("navigators with props from signals", () => {
  const [color] = createSignal("#123456");
  const [title] = createSignal("Title");
  const [on] = createSignal(true);
  const A = () => <Text>a</Text>;
  it("Stack", () => void render(() => <Stack screenOptions={{ headerTintColor: color(), headerShown: on() }} handleBack={on()} screens={{ a: { component: A, options: { title: title() } } }} />));
  it("Tabs", () => void render(() => <Tabs screenOptions={{ tabBarActiveTintColor: color() }} lazy={on()} screens={{ a: { component: A, options: { title: title() } } }} />));
  it("Drawer", () =>
    void render(() => (
      <SafeAreaProvider>
        <Drawer screenOptions={{ drawerActiveTintColor: color() }} swipeEnabled={on()} screens={{ a: { component: A, options: { title: title() } } }} />
      </SafeAreaProvider>
    )));
});
