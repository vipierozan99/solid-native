// @ts-nocheck-free
import "@vipierozan99/solid-native-core";
import { Drawer, useDrawer } from "@vipierozan99/solid-native-navigation/drawer";

type Routes = { inbox: undefined; starred: undefined; settings: undefined };

<Drawer<Routes>
  screens={{
    inbox: { component: Inbox, options: { title: "Inbox" } },
    starred: { component: Starred, options: { title: "Starred" } },
    settings: { component: Settings, options: { title: "Settings" } },
  }}
/>;

function Inbox() {
  const drawer = useDrawer<Routes>();
  return <Button title="Settings" onPress={() => drawer.navigate("settings")} />;
}

export {};
