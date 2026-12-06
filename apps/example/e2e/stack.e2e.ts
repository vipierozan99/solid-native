import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

test("push and pop a message: the avatar flies both ways, and the inbox's shows again", async () => {
  await app.open("stack");
  await app.waitFor("inbox");
  const before = await app.probe("layoutTransitions");

  await app.tap("open-message-1");
  expect(await app.queryAll("message-1")).toHaveLength(1);

  await app.back();
  expect(await app.queryAll("message-1")).toHaveLength(0);

  const after = await app.probe("layoutTransitions");
  // One shared flight each way, and every animation that started has finished.
  expect(after.shared! - before.shared!).toBe(2);
  expect(after.finished! - before.finished!).toBe(after.started! - before.started!);
  expect(after.animating).toBe(0);
  // The inbox's avatar is back, one copy, not hidden for the flight.
  const [avatar, ...rest] = await app.queryAll("avatar-1");
  expect(rest).toHaveLength(0);
  expect(avatar!.removed).toBe(false);
  expect(avatar!.props.opacity ?? 1).toBe(1);
});
