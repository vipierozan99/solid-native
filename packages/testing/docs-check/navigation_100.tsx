// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { Tabs, useTabs } from "@vipierozan99/solid-native-navigation";

type TabNames = { home: undefined; inbox: undefined; settings: undefined };

<Tabs<TabNames>
  screenOptions={{ tabBarActiveTintColor: "#2c4f7c" }}
  screens={{
    home: { component: Home, options: { title: "Home", icon: { drawable: "ic_tab_home" } } },
    inbox: { component: InboxStack, options: { title: "Inbox", icon: require("./inbox.png") } },
    settings: { component: Settings, options: { title: "Settings", badge: "1" } },
  }}
/>;

const tabs = useTabs<TabNames>(); // tabs.selected(), tabs.select("settings"), tabs.setOptions({ badge: undefined }), tabs.isFocused()

export {};
