import { createContext, createMemo, createSignal, For, isPending, Loading, Show, useContext } from "solid-js";
import { Pressable, StyleSheet, Text, View, type ViewProps } from "@vipierozan99/solid-native-core";

/**
 * Where a screen's content starts: below the status bar when launched bare (`--es screen …` for a
 * script), and just under the native header in the playground's stack, which provides 16.
 */
export const ScreenTop = createContext(56);
export const useScreenTop = () => useContext(ScreenTop);

export function App() {
  return (
    <View style={[styles.screen, { paddingTop: useScreenTop() }]}>
      <Text style={styles.title}>Solid Native</Text>
      <Counter />
      <List />
      <AsyncDemo />
    </View>
  );
}

/** A tap commits synchronously and only clones the path to the changed text. Long-press + adds 10. */
function Counter() {
  const [count, setCount] = createSignal(0);
  return (
    <Section title="Counter">
      <Text testID="count" style={styles.big}>
        Count: {count()}
      </Text>
      <Row>
        <Button testID="decrement" label="−" onPress={() => setCount(count() - 1)} />
        <Button
          testID="increment"
          label="+"
          onPress={() => setCount(count() + 1)}
          onLongPress={() => setCount(count() + 10)}
        />
      </Row>
    </Section>
  );
}

/** `For` keyed by item: inserts, removals and moves reuse native nodes. */
function List() {
  let nextId = 4;
  const [items, setItems] = createSignal([1, 2, 3]);
  return (
    <Section title="List">
      <Row>
        <Button testID="add" label="Add" onPress={() => setItems([...items(), nextId++])} />
        <Button testID="remove" label="Remove" onPress={() => setItems(items().slice(1))} />
        <Button testID="reverse" label="Reverse" onPress={() => setItems([...items()].reverse())} />
      </Row>
      <View testID="items" style={styles.items}>
        <For each={items()} fallback={<Text style={styles.muted}>Empty</Text>}>
          {(item) => (
            <View style={styles.item}>
              <Text>Item {item}</Text>
            </View>
          )}
        </For>
      </View>
    </Section>
  );
}

/** Async memo: first load shows the fallback; later loads keep the old value while pending. */
function AsyncDemo() {
  const [page, setPage] = createSignal(1);
  const data = createMemo(() => fetchPage(page()));
  return (
    <Section title="Async">
      {/* Every read of `data`, isPending included, must be inside the boundary: before the
          first value, a read outside it would hold the whole app's initial mount. */}
      <Loading fallback={<Text testID="loading" style={styles.muted}>Loading…</Text>}>
        <Row>
          <Text testID="page" style={{ opacity: isPending(data) ? 0.4 : 1 }}>
            {data()}
          </Text>
          <Show when={isPending(data)}>
            <Text style={styles.muted}>Refreshing…</Text>
          </Show>
        </Row>
      </Loading>
      <Row>
        <Button testID="next-page" label="Next page" onPress={() => setPage(page() + 1)} />
      </Row>
    </Section>
  );
}

export const ASYNC_DELAY_MS = 800;

function fetchPage(page: number): Promise<string> {
  return new Promise((resolve) => setTimeout(() => resolve(`Page ${page} loaded`), ASYNC_DELAY_MS));
}

export function Section(props: { title: string; children: ViewProps["children"] }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{props.title}</Text>
      {props.children}
    </View>
  );
}

export function Row(props: { children: ViewProps["children"] }) {
  return <View style={styles.row}>{props.children}</View>;
}

export function Button(props: { label: string; testID?: string; onPress: () => void; onLongPress?: () => void }) {
  return (
    <Pressable
      testID={props.testID}
      role="button"
      // 35 dp tall: the slop makes its touch area Material's 48 dp without moving the layout.
      hitSlop={{ top: 8, bottom: 8 }}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      onPress={() => props.onPress()}
      onLongPress={props.onLongPress && (() => props.onLongPress!())}
    >
      <Text style={styles.buttonLabel}>{props.label}</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: 56, paddingHorizontal: 16, backgroundColor: "#f6f7f9" },
  title: { fontSize: 28, fontWeight: "700", marginBottom: 16, color: "#111" },
  section: { backgroundColor: "white", borderRadius: 12, padding: 16, marginBottom: 12 },
  sectionTitle: { fontSize: 13, fontWeight: "600", color: "#666", marginBottom: 8 },
  big: { fontSize: 22, color: "#111", marginBottom: 8 },
  muted: { color: "#888" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  items: { marginTop: 8, gap: 4 },
  item: { padding: 8, borderRadius: 6, backgroundColor: "#eef1f5" },
  button: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: "#2c4f7c" },
  buttonPressed: { backgroundColor: "#1b3352" },
  buttonLabel: { color: "white", fontWeight: "600" },
});
