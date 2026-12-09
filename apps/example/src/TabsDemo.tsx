import { createEffect, createSignal, For } from "solid-js";
import { safeAreaInsets, Text, View } from "@vipierozan99/solid-native-core";
import { NavigationContainer, Tabs, useTabs, type NavigationState } from "@vipierozan99/solid-native-navigation";
import { Button, Row, styles } from "./App";
import { StackDemo } from "./StackDemo";

type TabNames = { home: undefined; inbox: undefined; settings: undefined };

/**
 * Native bottom tabs (@vipierozan99/solid-native-navigation on react-native-screens' Material tab bar): a
 * home tab, the stack demo's inbox in a tab (Back pops it, then goes to Home; tapping Inbox
 * again pops it to the top), and a settings tab with a badge it sets. Deep links:
 * `solidexample://demo/tabs/inbox/message/3`. Launch with `--es screen tabs`.
 *
 * In a NavigationContainer that keeps its state in memory: Home's Remount makes the tabs again
 * from it, as an app restores a saved state at launch (docs/navigation.md, "Saving the state").
 */
let saved: NavigationState | undefined;
const [generation, setGeneration] = createSignal(0);

export function TabsDemo() {
  return (
    <For each={[generation()]}>
      {() => (
        <NavigationContainer initialState={saved} onStateChange={(state) => (saved = state)}>
          <DemoTabs />
        </NavigationContainer>
      )}
    </For>
  );
}

function DemoTabs() {
  return (
    <Tabs<TabNames>
      testID="tabs"
      screenOptions={{ tabBarActiveTintColor: "#2c4f7c", tabBarInactiveTintColor: "#6b7280", tabBarBackgroundColor: "#ffffff" }}
      linking={{ screens: { home: "home", inbox: "inbox", settings: "settings" } }}
      screens={{
        home: { component: Home, options: { title: "Home", icon: { drawable: "ic_tab_home" }, tabBarItemTestID: "tab-home" } },
        inbox: {
          component: () => <StackDemo />,
          options: { title: "Inbox", icon: { drawable: "ic_tab_inbox" }, tabBarItemTestID: "tab-inbox" },
        },
        settings: { component: Settings, options: { title: "Settings", icon: { drawable: "ic_tab_settings" }, badge: "1", tabBarItemTestID: "tab-settings" } },
      }}
    />
  );
}

function Home() {
  const insets = safeAreaInsets();
  const tabs = useTabs<TabNames>();
  const [count, setCount] = createSignal(0);
  // React Navigation's useFocusEffect: runs each time the tab is selected again.
  const [visits, setVisits] = createSignal(0);
  createEffect(tabs.isFocused, (focused) => {
    if (focused) setVisits((n) => n + 1);
  });
  return (
    <View testID="tab-home-content" style={[styles.screen, { paddingTop: insets().top + 16 }]}>
      <Text style={styles.title}>Home</Text>
      <Text testID="home-count" style={styles.big}>{`Taps: ${count()}`}</Text>
      <Text testID="home-focus" style={styles.muted}>{`${tabs.isFocused() ? "focused" : "not focused"}, visit ${visits()}`}</Text>
      <Text style={[styles.muted, { marginBottom: 12 }]}>Switch tabs and come back: the count stays (tabs stay mounted).</Text>
      <Row>
        <Button testID="home-tap" label="Tap" onPress={() => setCount(count() + 1)} />
        <Button testID="go-settings" label="Settings (select)" onPress={() => tabs.select("settings")} />
        <Button testID="remount" label="Remount (restore)" onPress={() => setGeneration((g) => g + 1)} />
      </Row>
    </View>
  );
}

function Settings() {
  const insets = safeAreaInsets();
  const tabs = useTabs<TabNames>();
  return (
    <View testID="tab-settings-content" style={[styles.screen, { paddingTop: insets().top + 16 }]}>
      <Text style={styles.title}>Settings</Text>
      <Row>
        <Button testID="clear-badge" label="Clear badge (setOptions)" onPress={() => tabs.setOptions({ badge: undefined })} />
      </Row>
    </View>
  );
}
