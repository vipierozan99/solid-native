import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// The todo app from dogfooding 0.0.1 (src/todo/TodoApp.tsx). Its log had a tap on a row dropped
// right after a filter change re-bound the List's slots (Done, then All, then the row, 100 to
// 200 ms apart): not reproduced here since, and kept as a check. The taps go straight to adb,
// without waiting for the app to settle in between.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const center = async (testID: string) => {
  const [x, y, width, height] = (await app.query(testID)).rect!;
  return [(x + width / 2) * app.density, (y + height / 2) * app.density] as const;
};

test("a row tapped right after a filter change re-binds the List takes the press", async () => {
  await app.open("todo");
  const done = await center("filter-done");
  const all = await center("filter-all");
  const row = await center("toggle-b");
  let left = Number((await app.query("active-count")).text.split(" ")[0]);
  for (let round = 0; round < 6; round++) {
    await app.adb.tap(...done);
    await app.adb.tap(...all);
    await app.adb.tap(...row);
    // Row b toggles each round: one item more or fewer left.
    const expected = left === 2 ? 1 : 2;
    const count = await app.waitFor("active-count", (n) => n.text.startsWith(`${expected} `), { timeout: 3_000 });
    left = Number(count.text.split(" ")[0]);
    expect(left).toBe(expected);
  }
});

const keyboardShown = async () => /mInputShown=true/.test(await app.adb.adb("shell", "dumpsys", "input_method"));

test("Return adds the todo and the keyboard stays up for the next (submitBehavior=\"submit\")", async () => {
  await app.open("todo");
  await app.tap("new-todo", { ignore: ["animations"] });
  for (let i = 0; i < 30 && !(await keyboardShown()); i++) await new Promise((r) => setTimeout(r, 100));
  expect(await keyboardShown()).toBe(true);
  const before = Number((await app.query("active-count")).text.split(" ")[0]);
  // As the soft keyboard does: commit the word, then its return key (the editor action).
  await app.ime([["commit", "Milk"], ["action"]]);
  await app.waitFor("active-count", (n) => Number(n.text.split(" ")[0]) === before + 1);
  await new Promise((r) => setTimeout(r, 500));
  expect(await keyboardShown()).toBe(true);
  // Still focused: the next one types straight in.
  await app.ime([["commit", "Eggs"], ["action"]]);
  await app.waitFor("active-count", (n) => Number(n.text.split(" ")[0]) === before + 2);
});
