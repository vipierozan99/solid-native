// Stands in for `react-native/Libraries/AppState/AppState` under vitest: the app is `active` until a
// test calls `setAppState`, which sends `change` (and `blur`/`focus` as Android does).
type State = "active" | "background" | "inactive" | "unknown" | "extension";
type Event = "change" | "memoryWarning" | "blur" | "focus";
const listeners = new Map<Event, Set<(state?: State) => void>>();
const AppState = {
  currentState: "active" as State,
  isAvailable: true,
  addEventListener(event: Event, listener: (state?: State) => void) {
    let set = listeners.get(event);
    if (!set) listeners.set(event, (set = new Set()));
    set.add(listener);
    return { remove: () => void set!.delete(listener) };
  },
};

function emit(event: Event, state?: State): void {
  for (const listener of [...(listeners.get(event) ?? [])]) listener(state);
}

export function setAppState(state: State): void {
  if (state === AppState.currentState) return;
  if (state !== "active") emit("blur");
  AppState.currentState = state;
  emit("change", state);
  if (state === "active") emit("focus");
}

export function resetAppState(): void {
  AppState.currentState = "active";
  listeners.clear();
}

export default AppState;
