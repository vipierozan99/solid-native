import { createSignal, For } from "solid-js";
import { ScrollView, Text, TextInput, View } from "@solid-native/core";
import { Stack, useNavigation } from "@solid-native/navigation";
import { Button, Row, styles } from "./App";

type Routes = {
  inbox: undefined;
  message: { id: number };
  compose: undefined;
};

// The header is native, so screens need no top padding of their own.
const screen = { ...styles.screen, paddingTop: 16 };

const MESSAGES = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, from: ["Ada", "Grace", "Linus", "Barbara"][i % 4]!, subject: `Message ${i + 1}` }));

/** A native stack (@solid-native/navigation on react-native-screens): native header, transitions and Back. */
export function StackDemo() {
  return (
    <Stack<Routes>
      initial="inbox"
      screenOptions={{ headerStyle: { backgroundColor: "#2c4f7c" }, headerTintColor: "white" }}
      screens={{
        inbox: { component: Inbox, options: { title: "Inbox" } },
        message: { component: Message, options: ({ id }) => ({ title: `Message ${id}`, animation: "slide_from_right" }) },
        compose: { component: Compose, options: { title: "New message", presentation: "modal", animation: "slide_from_bottom", headerStyle: { backgroundColor: "#7c2c4f" } } },
      }}
    />
  );
}

function Inbox() {
  const nav = useNavigation<Routes>();
  return (
    <ScrollView testID="inbox" style={{ flex: 1, backgroundColor: "#f6f7f9" }} contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 80 }}>
      <Row>
        <Button testID="compose" label="Compose (modal)" onPress={() => nav.push("compose")} />
      </Row>
      <For each={MESSAGES}>
        {(m) => (
          <View style={styles.section}>
            <Text style={{ fontSize: 17, fontWeight: "600", color: "#111" }}>{m.subject}</Text>
            <Text style={[styles.muted, { marginBottom: 8 }]}>From {m.from}</Text>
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
  return (
    <View testID={`message-${props.params.id}`} style={screen}>
      <Text style={styles.big}>Message {props.params.id}</Text>
      <Text style={[styles.muted, { marginBottom: 16 }]}>
        Depth {nav.routes().length}. The header's arrow, Android's Back and Pop all pop this screen.
      </Text>
      <Row>
        <Button testID="next" label="Next message" onPress={() => nav.push("message", { id: props.params.id + 1 })} />
        <Button testID="pop" label="Pop" onPress={() => nav.pop()} />
        <Button testID="top" label="Pop to top" onPress={() => nav.popToTop()} />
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
      <Text style={styles.sectionTitle}>Body</Text>
      <TextInput testID="body" multiline value={text()} onChangeText={setText} style={{ minHeight: 120, backgroundColor: "white", borderRadius: 8, padding: 12, marginBottom: 12, textAlignVertical: "top" }} />
      <Row>
        <Button testID="send" label={`Send (${text().length})`} onPress={() => nav.pop()} />
      </Row>
    </View>
  );
}
