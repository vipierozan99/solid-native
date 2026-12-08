import { createMemo, createSignal } from "solid-js";

export interface Todo {
  id: string;
  title: string;
  done: boolean;
}

export type Filter = "all" | "active" | "done";

export const FILTERS: readonly Filter[] = ["all", "active", "done"];

/** Where the list is kept between launches. */
export interface TodoStorage {
  load(): Todo[];
  save(todos: readonly Todo[]): void;
}

let counter = 0;
function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}`;
}

/** Keeps only well-formed todos from parsed JSON. */
export function parseTodos(value: unknown): Todo[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (t): t is Todo => !!t && typeof t === "object" && typeof t.id === "string" && typeof t.title === "string" && typeof t.done === "boolean",
  );
}

/**
 * The app's state: the todos and the filter, as signals. Every change to the list is saved
 * through `storage`.
 */
export function createTodos(storage: TodoStorage) {
  const [todos, setTodosSignal] = createSignal<Todo[]>(storage.load());
  const [filter, setFilter] = createSignal<Filter>("all");

  // An updater, not a value: Solid 2 batches writes, so todos() can still be the old list
  // right after a write in the same tick.
  const update = (fn: (prev: Todo[]) => Todo[]) =>
    setTodosSignal((prev) => {
      const next = fn(prev);
      storage.save(next);
      return next;
    });

  const visible = createMemo(() => {
    const f = filter();
    const list = todos();
    if (f === "active") return list.filter((t) => !t.done);
    if (f === "done") return list.filter((t) => t.done);
    return list;
  });
  const activeCount = createMemo(() => todos().filter((t) => !t.done).length);
  const doneCount = createMemo(() => todos().length - activeCount());

  return {
    todos,
    visible,
    filter,
    setFilter,
    activeCount,
    doneCount,
    /** Adds a todo; blank titles are ignored. Returns whether one was added. */
    add(title: string): boolean {
      const trimmed = title.trim();
      if (!trimmed) return false;
      update((prev) => [...prev, { id: newId(), title: trimmed, done: false }]);
      return true;
    },
    toggle(id: string) {
      update((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
    },
    remove(id: string) {
      update((prev) => prev.filter((t) => t.id !== id));
    },
    clearDone() {
      update((prev) => prev.filter((t) => !t.done));
    },
  };
}

export type TodosState = ReturnType<typeof createTodos>;
