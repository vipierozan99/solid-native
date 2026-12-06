import { createSignal } from "solid-js";
import { safeAreaInsets, Text, View } from "@solid-native/core";
import { Tabs, useTabs } from "@solid-native/navigation";
import { Button, Row, styles } from "./App";
import { StackDemo } from "./StackDemo";

type TabNames = { home: undefined; inbox: undefined; settings: undefined };

/**
 * Native bottom tabs (@solid-native/navigation on react-native-screens' Material tab bar): a
 * home tab, the stack demo's inbox in a tab (Back pops it, then goes to Home; tapping Inbox
 * again pops it to the top), and a settings tab with a badge it sets. Deep links:
 * `solidexample://demo/tabs/inbox/message/3`. Launch with `--es screen tabs`.
 */
export function TabsDemo() {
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
  return (
    <View testID="tab-home-content" style={[styles.screen, { paddingTop: insets().top + 16 }]}>
      <Text style={styles.title}>Home</Text>
      <Text testID="home-count" style={styles.big}>{`Taps: ${count()}`}</Text>
      <Text style={[styles.muted, { marginBottom: 12 }]}>Switch tabs and come back: the count stays (tabs stay mounted).</Text>
      <Row>
        <Button testID="home-tap" label="Tap" onPress={() => setCount(count() + 1)} />
        <Button testID="go-settings" label="Settings (select)" onPress={() => tabs.select("settings")} />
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
