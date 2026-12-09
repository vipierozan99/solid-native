// The todo app from dogfooding 0.0.1 (~/code/todo at 19bcb3e), to chase a dropped tap after a
// filter change (TODO.md). Storage is in memory. Launch with `--es screen todo`.
import { Errored, For, Show, untrack } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import {
  List,
  Pressable,
  SafeAreaProvider,
  safeAreaInsets,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputHandle,
} from "@vipierozan99/solid-native-core";
import { createTodos, FILTERS, type Filter, type Todo, type TodoStorage } from "./todos";

declare const __DEV__: boolean;

/** In memory: the example app has no expo-file-system. */
let saved: Todo[] = [
  { id: "a", title: "Buy milk", done: true },
  { id: "b", title: "Walk the dog", done: false },
  { id: "c", title: "Write the report", done: true },
  { id: "d", title: "Call mum", done: false },
] as Todo[];
const memoryStorage: TodoStorage = { load: () => saved, save: (todos) => void (saved = [...todos]) };

const FILTER_LABELS: Record<Filter, string> = { all: "All", active: "Active", done: "Done" };

/** The root. `storage` is where the list is kept: the device's files unless a test gives another. */
export function App(props: { storage?: TodoStorage }) {
  return (
    <CrashScreen>
      <SafeAreaProvider>
        {/* The screen is light whatever the system theme: dark icons. */}
        <StatusBar barStyle="dark-content" />
        <TodoScreen storage={props.storage ?? memoryStorage} />
      </SafeAreaProvider>
    </CrashScreen>
  );
}

function CrashScreen(props: { children: JSX.Element }) {
  return (
    <>
      {__DEV__ ? (
        props.children
      ) : (
        <Errored
          fallback={(error, reset) => {
            console.error(error());
            return (
              <View style={styles.crash}>
                <Text style={styles.title}>Something went wrong</Text>
                <Pressable testID="crash-retry" onPress={reset} style={[styles.button, { marginTop: 24, alignSelf: "flex-start" }]}>
                  <Text style={styles.buttonText}>Try again</Text>
                </Pressable>
              </View>
            );
          }}
        >
          {props.children}
        </Errored>
      )}
    </>
  );
}

function TodoScreen(props: { storage: TodoStorage }) {
  // Read once: the storage doesn't change over the screen's life.
  const state = createTodos(untrack(() => props.storage));
  const insets = safeAreaInsets();
  let input: TextInputHandle | undefined;
  let draft = "";

  const submit = () => {
    if (state.add(draft)) {
      draft = "";
      input?.clear();
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets().top + 24, paddingBottom: insets().bottom }]}>
      <Text style={styles.title}>Todos</Text>

      <View style={styles.inputRow}>
        <TextInput
          testID="new-todo"
          ref={(h) => (input = h)}
          style={styles.input}
          placeholder="What needs doing?"
          placeholderTextColor="#a0aec0"
          returnKeyType="done"
          // Return adds the todo and keeps the keyboard up for the next one (a single-line
          // input's default, "blurAndSubmit", would put it away after each).
          submitBehavior="submit"
          onChangeText={(text) => (draft = text)}
          onSubmitEditing={submit}
        />
        <Pressable
          testID="add"
          onPress={submit}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          accessibilityRole="button"
          accessibilityLabel="Add todo"
        >
          <Text style={styles.buttonText}>Add</Text>
        </Pressable>
      </View>

      <View style={styles.filters}>
        <For each={FILTERS}>
          {(f) => (
            <Pressable
              testID={`filter-${f}`}
              onPress={() => state.setFilter(f)}
              style={() => [styles.filter, state.filter() === f && styles.filterActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: state.filter() === f }}
            >
              <Text style={[styles.filterText, state.filter() === f && styles.filterTextActive]}>{FILTER_LABELS[f]}</Text>
            </Pressable>
          )}
        </For>
      </View>

      <List
        testID="todo-list"
        style={styles.list}
        each={state.visible()}
        key={(t) => t.id}
        keyboardShouldPersistTaps="handled"
        separator={() => <View style={styles.separator} />}
        empty={
          <Text testID="empty" style={styles.empty}>
            {state.todos().length === 0 ? "Nothing to do yet." : `No ${FILTER_LABELS[state.filter()].toLowerCase()} todos.`}
          </Text>
        }
      >
        {(todo) => <TodoRow todo={todo()} onToggle={() => state.toggle(todo().id)} onDelete={() => state.remove(todo().id)} />}
      </List>

      <View style={styles.footer}>
        <Text testID="active-count" style={styles.footerText}>
          {state.activeCount()} {state.activeCount() === 1 ? "item" : "items"} left
        </Text>
        <Show when={state.doneCount() > 0}>
          <Pressable testID="clear-done" onPress={() => state.clearDone()} style={styles.clear} accessibilityRole="button">
            <Text style={styles.clearText}>Clear done</Text>
          </Pressable>
        </Show>
      </View>
    </View>
  );
}

function TodoRow(props: { todo: Todo; onToggle: () => void; onDelete: () => void }) {
  return (
    <View style={styles.row}>
      <Pressable
        testID={`toggle-${props.todo.id}`}
        onPress={props.onToggle}
        style={styles.toggleArea}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: props.todo.done }}
        accessibilityLabel={props.todo.title}
      >
        <View style={[styles.checkbox, props.todo.done && styles.checkboxDone]}>
          <Show when={props.todo.done}>
            <Text style={styles.check}>✓</Text>
          </Show>
        </View>
        <Text testID={`title-${props.todo.id}`} style={[styles.rowText, props.todo.done && styles.rowTextDone]}>
          {props.todo.title}
        </Text>
      </Pressable>
      <Pressable
        testID={`delete-${props.todo.id}`}
        onPress={props.onDelete}
        style={({ pressed }) => [styles.delete, pressed && styles.deletePressed]}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${props.todo.title}`}
      >
        <Text style={styles.deleteText}>✕</Text>
      </Pressable>
    </View>
  );
}

const ACCENT = "#2b6cb0";

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20, backgroundColor: "#f6f7f9" },
  crash: { flex: 1, justifyContent: "center", padding: 24, backgroundColor: "#f6f7f9" },
  title: { fontSize: 32, fontWeight: "700", color: "#111" },
  inputRow: { flexDirection: "row", alignItems: "center", marginTop: 20, gap: 8 },
  input: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    backgroundColor: "white",
    fontSize: 16,
    color: "#111",
  },
  button: { minHeight: 48, minWidth: 64, justifyContent: "center", alignItems: "center", paddingHorizontal: 18, borderRadius: 10, backgroundColor: ACCENT },
  buttonPressed: { backgroundColor: "#2c5282" },
  buttonText: { color: "white", fontSize: 16, fontWeight: "600" },
  filters: { flexDirection: "row", marginTop: 16, gap: 8 },
  filter: { minHeight: 48, minWidth: 64, justifyContent: "center", alignItems: "center", paddingHorizontal: 16, borderRadius: 24, backgroundColor: "#edf2f7" },
  filterActive: { backgroundColor: ACCENT },
  filterText: { fontSize: 15, fontWeight: "600", color: "#4a5568" },
  filterTextActive: { color: "white" },
  list: { flex: 1, marginTop: 16, borderRadius: 12, backgroundColor: "white" },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 56, backgroundColor: "#e2e8f0" },
  empty: { padding: 24, textAlign: "center", fontSize: 15, color: "#a0aec0" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 56 },
  toggleArea: { flex: 1, flexDirection: "row", alignItems: "center", minHeight: 56, paddingLeft: 16, paddingRight: 8 },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: "#cbd5e0", justifyContent: "center", alignItems: "center" },
  checkboxDone: { borderColor: "#38a169", backgroundColor: "#38a169" },
  check: { color: "white", fontSize: 14, fontWeight: "700" },
  rowText: { flex: 1, marginLeft: 16, fontSize: 16, color: "#1a202c" },
  rowTextDone: { color: "#a0aec0", textDecorationLine: "line-through" },
  delete: { width: 48, height: 48, justifyContent: "center", alignItems: "center", borderRadius: 24, marginRight: 4 },
  deletePressed: { backgroundColor: "#fed7d7" },
  deleteText: { fontSize: 18, color: "#e53e3e" },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 56 },
  footerText: { fontSize: 14, color: "#718096" },
  clear: { minHeight: 48, justifyContent: "center", paddingHorizontal: 12 },
  clearText: { fontSize: 14, color: ACCENT, fontWeight: "600" },
});
