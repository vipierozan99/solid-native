import { afterAll, beforeAll, expect, test } from "vitest";
import type { Todo } from "../src/todo/todos";
import { App } from "./driver/app";

// The todo app (src/todo/TodoApp.tsx). Each test sets the list it starts from through the app's
// state (docs/testing.md, "App state"), acts through real input over adb, and checks what's on
// screen.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const todo = (id: string, done = false): Todo => ({ id, title: id, done });

const center = async (testID: string) => {
  const [x, y, width, height] = (await app.query(testID)).rect!;
  return [(x + width / 2) * app.density, (y + height / 2) * app.density] as const;
};

const left = (n: number) => `${n} ${n === 1 ? "item" : "items"} left`;

// From dogfooding 0.0.1: a tap on a row dropped right after a filter change re-bound the List's
// slots (Done, then All, then the row, 100 to 200 ms apart). Not reproduced since; kept as a
// check. The taps go straight to adb, without waiting for the app to settle in between.
test("a row tapped right after a filter change re-binds the List takes the press", async () => {
  await app.open("todo");
  await app.state("todo-list").set("todos", [todo("a", true), todo("b"), todo("c", true)]);
  const done = await center("filter-done");
  const all = await center("filter-all");
  const row = await center("toggle-b");
  for (let round = 0; round < 6; round++) {
    await app.adb.tap(...done);
    await app.adb.tap(...all);
    await app.adb.tap(...row);
    // Row b toggles each round.
    const expected = left(round % 2 === 0 ? 0 : 1);
    expect((await app.waitFor("active-count", (n) => n.text === expected, { timeout: 3_000 })).text).toBe(expected);
  }
});

test('Return adds the todo and the keyboard stays up for the next (submitBehavior="submit")', async () => {
  await app.open("todo");
  const todos = app.state("todo-list");
  await todos.set("todos", []);
  await app.tap("new-todo", { ignore: ["animations"] });
  await app.until(() => app.keyboardShown(), (shown) => shown, { timeout: 3_000 });
  // As the soft keyboard does: commit the word, then its return key (the editor action).
  await app.ime([["commit", "Milk"], ["action"]]);
  await app.waitFor("active-count", (n) => n.text === left(1));
  await new Promise((r) => setTimeout(r, 500));
  expect(await app.keyboardShown()).toBe(true);
  // Still focused: the next one types straight in.
  await app.ime([["commit", "Eggs"], ["action"]]);
  await app.waitFor("active-count", (n) => n.text === left(2));
  // The rows' testIDs hold the ids the app made up: read those from its state, check the screen.
  const ids = (await todos.get<Todo[]>("todos")).map((t) => t.id);
  // The List also holds a zero-size copy of each new row: the laid-out one is what's shown.
  const shown = (id: string) => app.waitFor(`title-${id}`, (n) => !!n.rect && n.rect[2] > 0);
  expect(await Promise.all(ids.map(async (id) => (await shown(id)).text))).toEqual(["Milk", "Eggs"]);
});

test("each filter shows its own empty state", async () => {
  await app.open("todo");
  const todos = app.state("todo-list");
  await todos.set("todos", [todo("a")]);
  await app.tap("filter-done");
  expect((await app.query("empty")).text).toBe("No done todos.");
  await todos.set("todos", [todo("a", true)]);
  await app.tap("filter-active");
  expect((await app.query("empty")).text).toBe("No active todos.");
  await todos.set("todos", []);
  await app.tap("filter-all");
  expect((await app.query("empty")).text).toBe("Nothing to do yet.");
});

// Sixty todos would take sixty rounds of typing to set up.
test("Clear done with a long list", async () => {
  await app.open("todo");
  await app.state("todo-list").set(
    "todos",
    Array.from({ length: 60 }, (_, i) => todo(`t${i}`, i % 3 === 0)),
  );
  expect((await app.query("active-count")).text).toBe(left(40));
  await app.tap("clear-done");
  expect((await app.queryAll("clear-done")).filter((n) => !n.removed)).toEqual([]);
  expect((await app.query("active-count")).text).toBe(left(40));
  await app.tap("filter-done");
  expect((await app.query("empty")).text).toBe("No done todos.");
});
