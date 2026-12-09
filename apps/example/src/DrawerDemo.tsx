import type { JSX } from "@vipierozan99/solid-native-renderer";
import { Pressable, ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import { Stack } from "@vipierozan99/solid-native-navigation";
import { Drawer, useDrawer } from "@vipierozan99/solid-native-navigation/drawer";
import { Button, Row, styles } from "./App";

type Routes = {
  inbox: undefined;
  starred: undefined;
  settings: { section: string };
};

/** The menu button in each screen's header: opens the drawer. */
function MenuButton(props: { id: string; tintColor?: string }) {
  const drawer = useDrawer();
  return (
    <Pressable
      testID={props.id}
      hitSlop={8}
      onPress={() => drawer.open()}
      style={({ pressed }) => ({
        paddingRight: 16,
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Text style={{ color: props.tintColor, fontSize: 22 }}>☰</Text>
    </Pressable>
  );
}

/** A drawer screen: a stack with one screen, for its native header and its menu button. */
function screen(title: string, body: () => JSX.Element) {
  return () => (
    <Stack<{ main: undefined }>
      initial="main"
      screenOptions={{
        headerStyle: { backgroundColor: "#2c4f7c" },
        headerTintColor: "white",
      }}
      screens={{
        main: {
          component: body,
          options: {
            title,
            headerLeft: (header) => (
              <MenuButton
                id={`menu-${title.toLowerCase()}`}
                tintColor={header.tintColor}
              />
            ),
            // On Android a left view hides the toolbar's title: show it as a view.
            headerTitle: (header) => (
              <Text
                style={{ color: header.tintColor, fontSize: 20, fontWeight: "500" }}
              >
                {title}
              </Text>
            ),
          },
        },
      }}
    />
  );
}

function Page(props: { id: string; text: string }) {
  const drawer = useDrawer<Routes>();
  return (
    <ScrollView
      testID={props.id}
      style={{ flex: 1, backgroundColor: "#f6f7f9" }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
    >
      <Text style={styles.big}>{props.text}</Text>
      {props.id === "settings-page" && (
        <Text testID="settings-section" style={styles.muted}>
          {`Section: ${(drawer.params() as Routes["settings"]).section}`}
        </Text>
      )}
      <Text testID={`${props.id}-state`} style={styles.muted}>
        {drawer.isOpen() ? "Drawer open" : "Drawer closed"}
      </Text>
      <Text style={styles.muted}>
        Swipe from the left edge, or tap ☰, to open the drawer. Back closes it.
      </Text>
      <Row>
        <Button
          testID={`${props.id}-toggle`}
          label="Toggle drawer"
          onPress={() => drawer.toggle()}
        />
        <Button
          testID={`${props.id}-settings`}
          label="Go to settings"
          onPress={() =>
            drawer.navigate("settings", { section: "notifications" })
          }
        />
      </Row>
      <View style={{ height: 600 }} />
    </ScrollView>
  );
}

/**
 * A drawer (@vipierozan99/solid-native-navigation/drawer) with a native stack in each screen: the stack's
 * header has a menu button (`headerLeft`) that opens it. Launch with `--es screen drawer`.
 */
export function DrawerDemo() {
  return (
    <Drawer<Routes>
      testID="drawer"
      // Wider than the system's back gesture at the edge (about 24-30 dp, with gesture navigation).
      swipeEdgeWidth={48}
      screens={{
        inbox: {
          component: screen("Inbox", () => (
            <Page id="inbox-page" text="Inbox" />
          )),
          options: { title: "Inbox" },
        },
        starred: {
          component: screen("Starred", () => (
            <Page id="starred-page" text="Starred" />
          )),
          options: { title: "Starred" },
        },
        settings: {
          component: screen("Settings", () => (
            <Page id="settings-page" text="Settings" />
          )),
          // From the drawer's list: these; from "Go to settings": the section it passes.
          initialParams: { section: "general" },
          options: { title: "Settings" },
        },
      }}
    />
  );
}
