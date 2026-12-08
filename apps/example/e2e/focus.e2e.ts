import { afterAll, beforeAll, expect, test } from "vitest";
import { App } from "./driver/app";

// Focus that opens the keyboard (FocusDemo.tsx; TODO.md, from dogfooding 0.0.1). The emulator's
// Gboard must show its soft keyboard (docs/testing.md, "Devices").

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

const keyboardShown = () => app.waitFor("keyboard-state", (n) => n.text === "keyboard shown", { timeout: 5_000 });

test("autoFocus on a screen opens the keyboard", async () => {
  await app.open("focus");
  await app.tap("open-plain");
  expect((await keyboardShown()).text).toBe("keyboard shown");
});

test("autoFocus in a Modal opens the keyboard", async () => {
  await app.open("focus");
  await app.tap("open-modal-auto");
  expect((await keyboardShown()).text).toBe("keyboard shown");
});

test("focus() in a Modal's onShow opens the keyboard", async () => {
  await app.open("focus");
  await app.tap("open-modal-show");
  expect((await keyboardShown()).text).toBe("keyboard shown");
});
