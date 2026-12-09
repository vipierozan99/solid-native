import { createSignal, For, onCleanup } from "solid-js";
// The animated package handles `sharedTransitionTag`: loaded for its prop handlers.
import "@vipierozan99/solid-native-animated";
import { Pressable, ScrollView, Text, TextInput, View } from "@vipierozan99/solid-native-core";
import { Stack, useNavigation } from "@vipierozan99/solid-native-navigation";
import { Button, Row, styles } from "./App";

type Routes = {
  inbox: undefined;
  message: { id: number };
  compose: undefined;
};

// The header is native, so screens need no top padding of their own.
const screen = { ...styles.screen, paddingTop: 16 };

const MESSAGES = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, from: ["Ada", "Grace", "Linus", "Barbara"][i % 4]!, subject: `Message ${i + 1}` }));

/**
 * A native stack (@vipierozan99/solid-native-navigation on react-native-screens): native header, transitions
 * and Back. Each message's avatar has a `sharedTransitionTag`, so it flies between the inbox and
 * the message screen, and to the compose modal (its recipient). `scenario="shared"`
 * (`--es screen stack --es scenario shared`) pushes and pops message 1 from a timer and logs the
 * transition stats; `scenario="modal"` does the same with the compose modal.
 */
export function StackDemo(props: { scenario?: string }) {
  if (props.scenario === "shared") driveShared(() => ["message", { id: 1 }]);
  if (props.scenario === "modal") driveShared(() => ["compose", undefined]);
  return (
    <Stack<Routes>
      initial="inbox"
      // Deep links: the rest of a link the playground or a tab took the start of
      // (`solidexample://demo/stack/message/3`).
      linking={{ screens: { inbox: "", message: { path: "message/:id", parse: { id: Number } }, compose: "compose" } }}
      screenOptions={{ headerStyle: { backgroundColor: "#2c4f7c" }, headerTintColor: "white" }}
      screens={{
        inbox: { component: Inbox, options: { title: "Inbox" } },
        message: { component: Message, options: ({ id }) => ({ title: `Message ${id}`, animation: "slide_from_right" }) },
        compose: { component: Compose, options: { title: "New message", presentation: "modal", animation: "slide_from_bottom", headerStyle: { backgroundColor: "#7c2c4f" } } },
      }}
    />
  );
}

let driver: ((nav: ReturnType<typeof useNavigation<Routes>>) => void) | undefined;

const solidUI = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidUI as
  | { layoutTransitionStats(): Record<string, number> }
  | undefined;

function driveShared(route: () => [name: "message", params: { id: number }] | [name: "compose", params: undefined]) {
  driver = (nav) => {
    let i = 0;
    const timer = setInterval(() => {
      i++;
      if (i > 6) {
        clearInterval(timer);
        console.log(`[Stack] stats=${JSON.stringify(solidUI?.layoutTransitionStats())}`);
        console.log("[Stack] done");
        return;
      }
      console.log(`[Stack] step ${i} ${i % 2 ? "push" : "pop"}`);
      if (i % 2) nav.push(...(route() as ["message", { id: number }]));
      else nav.pop();
    }, 2000);
    onCleanup(() => clearInterval(timer));
  };
}

function Avatar(props: { id: number; size: number }) {
  return (
    <View
      testID={`avatar-${props.id}`}
      sharedTransitionTag={`avatar-${props.id}`}
      style={{ width: props.size, height: props.size, borderRadius: props.size / 2, backgroundColor: AVATAR_COLORS[props.id % AVATAR_COLORS.length] }}
    />
  );
}

const AVATAR_COLORS = ["#e53e3e", "#dd6b20", "#38a169", "#3182ce", "#805ad5"];

/** A header button: text in the header's tint color. */
function HeaderButton(props: { testID: string; label: string; color?: string; onPress: () => void }) {
  return (
    <Pressable testID={props.testID} onPress={props.onPress} hitSlop={8} style={({ pressed }) => ({ paddingHorizontal: 12, opacity: pressed ? 0.5 : 1 })}>
      <Text style={{ color: props.color, fontSize: 18, fontWeight: "600" }}>{props.label}</Text>
    </Pressable>
  );
}

function Inbox() {
  const nav = useNavigation<Routes>();
  driver?.(nav);
  const [query, setQuery] = createSignal("");
  // Header views: a compose button, and a search bar that filters the inbox.
  nav.setOptions({
    headerRight: (header) => <HeaderButton testID="header-compose" label="+" color={header.tintColor} onPress={() => nav.push("compose")} />,
    headerSearchBarOptions: {
      placeholder: "Search messages",
      textColor: "white",
      hintTextColor: "#cbd5e0",
      headerIconColor: "white",
      onChangeText: (event) => setQuery((event.nativeEvent as { text?: string }).text ?? ""),
    },
  });
  const shown = () => MESSAGES.filter((m) => `${m.subject} ${m.from}`.toLowerCase().includes(query().toLowerCase()));
  return (
    <ScrollView testID="inbox" style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 80 }}>
      <Row>
        <Button testID="compose" label="Compose (modal)" onPress={() => nav.push("compose")} />
        {/* The stack's first screen: goBack leaves it for the navigator around (the menu, or a tab). */}
        <Button testID="inbox-back" label="Back (goBack)" onPress={() => nav.goBack()} />
      </Row>
      <Text testID="inbox-focused" style={styles.muted}>
        {nav.isFocused() ? "Focused" : "Not focused"}
      </Text>
      <Text testID="inbox-count" style={styles.muted}>
        {shown().length} messages{query() ? ` matching "${query()}"` : ""}
      </Text>
      <For each={shown()}>
        {(m) => (
          <View testID={`message-row-${m.id}`} style={styles.section}>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center", marginBottom: 8 }}>
              <Avatar id={m.id} size={40} />
              <View>
                <Text style={{ fontSize: 17, fontWeight: "600", color: "#111" }}>{m.subject}</Text>
                <Text style={styles.muted}>From {m.from}</Text>
              </View>
            </View>
            <Button testID={`open-message-${m.id}`} label="Open" onPress={() => nav.push("message", { id: m.id })} />
          </View>
        )}
      </For>
    </ScrollView>
  );
}

function Message(props: { params: { id: number } }) {
  const nav = useNavigation<Routes>();
  const [starred, setStarred] = createSignal(false);
  nav.setOptions({
    headerRight: (header) => (
      <HeaderButton testID="header-star" label={starred() ? "★" : "☆"} color={header.tintColor} onPress={() => setStarred(!starred())} />
    ),
  });
  return (
    <View testID={`message-${props.params.id}`} style={screen}>
      <View style={{ alignItems: "center", marginBottom: 16 }}>
        <Avatar id={props.params.id} size={160} />
      </View>
      <Text style={styles.big}>Message {props.params.id}</Text>
      <Text style={[styles.muted, { marginBottom: 16 }]}>
        Depth {nav.routes().length}. The header's arrow, Android's Back and Pop all pop this screen.
      </Text>
      <Row>
        <Button testID="next" label="Next message" onPress={() => nav.push("message", { id: props.params.id + 1 })} />
        <Button testID="pop" label="Pop" onPress={() => nav.pop()} />
        <Button testID="top" label="Pop to top" onPress={() => nav.popToTop()} />
        <Button testID="to-inbox" label="Inbox (navigate)" onPress={() => nav.navigate("inbox")} />
        {/* The title is made from the params (options: ({ id }) => …): it follows. */}
        <Button testID="show-9" label="Show 9 here (setParams)" onPress={() => nav.setParams({ id: 9 })} />
        <Button
          testID="star"
          label={starred() ? "Unstar" : "Star (setOptions)"}
          onPress={() => {
            const next = !starred();
            setStarred(next);
            nav.setOptions({ title: `${next ? "★ " : ""}Message ${props.params.id}` });
          }}
        />
      </Row>
    </View>
  );
}

function Compose() {
  const nav = useNavigation<Routes>();
  const [text, setText] = createSignal("");
  return (
    <View testID="compose-screen" style={screen}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
        <Avatar id={1} size={64} />
        <Text style={{ marginLeft: 12 }}>To Ada</Text>
      </View>
      <Text style={styles.sectionTitle}>Body</Text>
      <TextInput testID="body" multiline onChangeText={setText} style={{ minHeight: 120, backgroundColor: "white", borderRadius: 8, padding: 12, marginBottom: 12, textAlignVertical: "top" }} />
      <Row>
        <Button testID="send" label={`Send (${text().length})`} onPress={() => nav.pop()} />
      </Row>
    </View>
  );
}
