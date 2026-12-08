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
