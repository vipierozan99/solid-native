import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { App } from "./driver/app";

// TextInput (docs/textinput.md), on the `textinput` screen (src/TextInputDemo.tsx): the
// controller on the UI thread, the keyboard's composing word (played by the app's ImeDriver),
// JS's reads and writes, and a form library's field on top of them. Keystrokes go in as adb key
// events, several per frame.

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(() => app?.close());

beforeEach(async () => {
  await app.open("textinput");
});

const BACKSPACE = 67;

/** Waits for a label's text to be `text`, and returns it. */
async function label(testID: string, text: string): Promise<string> {
  try {
    return (await app.waitFor(testID, (n) => n.text === text, { timeout: 5_000 })).text;
  } catch {
    // What it says instead, for the failure.
    return (await app.query(testID)).text ?? "";
  }
}

/** Taps a button, scrolled above the keyboard first if it's up (the page doesn't move for it). */
async function press(testID: string, options: { wait?: boolean } = {}): Promise<void> {
  await app.reveal(testID);
  await app.tap(testID, options);
}

/** Focuses an input: scrolled into view, then tapped. */
async function focus(testID: string): Promise<void> {
  await app.reveal(testID);
  // A tap on an input that already has focus sends JS nothing: wait for idle, not an input.
  await app.tap(testID, { wait: false });
  await app.idle();
}

test("a controller rewrites what's typed before it's drawn, and JS sees its result", async () => {
  await focus("formatted");
  await app.typeText("a-b-c1x2y3z");
  expect(await label("codeJS", "JS sees: ABC1X2Y3Z")).toBe("JS sees: ABC1X2Y3Z");
  expect(await app.nativeText("formatted")).toBe("ABC1X2Y3Z");
  // maxLength(12) in the chain: what goes over is dropped.
  await app.typeText("qwertyuiop");
  expect(await label("codeJS", "JS sees: ABC1X2Y3ZQWE")).toBe("JS sees: ABC1X2Y3ZQWE");
  expect(await app.nativeText("formatted")).toBe("ABC1X2Y3ZQWE");
});

test("the controller goes on while JS is blocked", async () => {
  await focus("formatted");
  await press("block", { wait: false });
  const blocked = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await app.typeText("q-w", { wait: false });
  // Native has the controlled text while JS is still blocked (3 s from the tap).
  expect(await app.nativeText("formatted")).toBe("QW");
  expect(Date.now() - blocked).toBeLessThan(3_000);
  expect(await label("codeJS", "JS sees: QW")).toBe("JS sees: QW");
});

test("a mask formats as typed, and Backspace drops a trailing separator with its digit", async () => {
  await focus("phone");
  await app.typeText("5551234567");
  expect(await label("phone-js", "(555) 123-4567 · digits 5551234567")).toBe("(555) 123-4567 · digits 5551234567");
  expect(await app.nativeText("phone")).toBe("(555) 123-4567");
  for (let i = 0; i < 4; i++) await app.key(BACKSPACE);
  expect(await label("phone-js", "(555) 123 · digits 555123")).toBe("(555) 123 · digits 555123");
  expect(await app.nativeText("phone")).toBe("(555) 123");
});

test("a refused keystroke never lands", async () => {
  await focus("limited");
  await app.typeText("abcdefgh");
  expect(await label("limited-js", "JS sees: abcde")).toBe("JS sees: abcde");
  expect(await app.nativeText("limited")).toBe("abcde");
});

test("a custom controller keeps the cursor at the end, even after a tap elsewhere", async () => {
  await focus("amount");
  await app.typeText("12345");
  expect(await app.nativeText("amount")).toBe("$123.45");
  // Tap near the left edge of the field: the cursor would go to the start.
  const [x, y, , height] = (await app.reveal("amount")).rect!;
  await app.tapAt(x + 14, y + height / 2, { wait: false });
  await app.idle();
  await press("amount-read");
  expect(await label("amount-read-out", '"$123.45" 7-7')).toBe('"$123.45" 7-7');
  await app.typeText("6");
  expect(await app.nativeText("amount")).toBe("$1234.56");
});

test("upperCase waits for the keyboard's composing word, and JS hears it's composing", async () => {
  await focus("compose-upper");
  const states = await app.ime([["compose", "ab"], ["commit", "abc"]]);
  // While composing: left alone. Committed: upper-cased.
  expect(states).toEqual([
    { text: "ab", selection: { start: 2, end: 2 }, composing: { start: 0, end: 2 } },
    { text: "ABC", selection: { start: 3, end: 3 }, composing: null },
  ]);
  expect(await label("compose-upper-js", "JS sees: ABC")).toBe("JS sees: ABC");
  // A word the keyboard ends without changing it (a tap elsewhere): no change event, but core's
  // Android library says so, and upperCase gets the finished word.
  expect(await app.ime([["compose", "de"], ["finish"]])).toEqual([
    { text: "ABCde", selection: { start: 5, end: 5 }, composing: { start: 3, end: 5 } },
    { text: "ABCDE", selection: { start: 5, end: 5 }, composing: null },
  ]);
  expect(await label("compose-upper-js", "JS sees: ABCDE")).toBe("JS sees: ABCDE");
});

test("a rewrite under the composing word ends it, and the keyboard's next word starts after it", async () => {
  await focus("compose-filter");
  const states = await app.ime([
    ["compose", "ab"],
    // "1" is filtered out while composing: the word ends where it stands.
    ["compose", "ab1"],
    // The keyboard's next composing text is a new word, not "ab" again.
    ["compose", "c"],
    ["finish"],
  ]);
  expect(states).toEqual([
    { text: "ab", selection: { start: 2, end: 2 }, composing: { start: 0, end: 2 } },
    { text: "ab", selection: { start: 2, end: 2 }, composing: null },
    { text: "abc", selection: { start: 3, end: 3 }, composing: { start: 2, end: 3 } },
    { text: "abc", selection: { start: 3, end: 3 }, composing: null },
  ]);
  expect(await label("compose-filter-js", "JS sees: abc")).toBe("JS sees: abc");
});

/** Native's states, `text start-end`, for a compact comparison. */
const shown = (states: { text: string; selection: { start: number; end: number } }[]) =>
  states.map((state) => `${state.text} ${state.selection.start}-${state.selection.end}`);

test("a mask: an edit in the middle, a selection kept, a paste over it", async () => {
  await focus("phone");
  const states = await app.ime([
    ["commit", "5551234567"],
    // A digit after the area code: the rest shifts, the cursor follows the digit.
    ["select", "4:4"],
    ["commit", "9"],
    // Select all (long-press, the menu): stays a selection.
    ["select", "0:14"],
    ["state"],
    // A paste over it, formatted another way.
    ["paste", "555.987.6543"],
    // One with the country code: it goes, the number fills the slots.
    ["select", "0:14"],
    ["paste", "+1 (555) 246-8013"],
  ]);
  expect(shown(states)).toEqual([
    "(555) 123-4567 14-14",
    "(555) 123-4567 4-4",
    "(555) 912-3456 7-7",
    "(555) 912-3456 0-14",
    "(555) 912-3456 0-14",
    "(555) 987-6543 14-14",
    "(555) 987-6543 0-14",
    "(555) 246-8013 14-14",
  ]);
  expect(await label("phone-js", "(555) 246-8013 · digits 5552468013")).toBe("(555) 246-8013 · digits 5552468013");
});

test("the keyboard's batch edit (autocorrect replacing a word) goes through the controller", async () => {
  await focus("formatted");
  // Gboard's autocorrect: in one batch, delete the word and commit the correction.
  const states = await app.ime([
    ["commit", "ab1"],
    ["correct", "3:xyz "],
  ]);
  expect(shown(states)).toEqual(["AB1 3-3", "XYZ 3-3"]);
  expect(await label("codeJS", "JS sees: XYZ")).toBe("JS sees: XYZ");
});

test("paste, autofill and an accessibility service go through the controller", async () => {
  await focus("limited");
  const states = await app.ime([
    ["a11y", "toolongtext"],
    ["autofill", "abc"],
    ["a11y", "abcdefg"],
  ]);
  // Refused, the text and the cursor stay (a set text is a new Editable, its cursor at 0 for
  // a moment inside the change: not a cursor move).
  expect(shown(states)).toEqual([" 0-0", "abc 3-3", "abc 3-3"]);
  await focus("otp-box-0");
  await app.ime([["paste", "Your code is 482-913. Do not share it."]]);
  expect(await label("otp-js", "Verifying 482913…")).toBe("Verifying 482913…");
});

test("undo takes back a keystroke with the controller's correction", async () => {
  // The correction is set inside the change, so Android's undo history merges it into the
  // keystroke; as an edit of its own, undo would bring back what the controller rewrote, the
  // controller would rewrite it again, and undo would never get past it.
  await focus("phone");
  const digits = [..."5551234"].map((digit) => ["commit", digit] as ["commit", string]);
  const phone = await app.ime([...digits, ["undo"]]);
  expect(phone.at(-2)!.text).toBe("(555) 123-4");
  expect(phone.at(-1)!.text).toBe("");
  await focus("compose-upper");
  const upper = await app.ime([["commit", "a"], ["commit", "b"], ["commit", "c"], ["undo"], ["undo"], ["undo"]]);
  expect(upper[2]!.text).toBe("ABC");
  expect(upper.at(-1)!.text).toBe("");
});

test("JS writes go through and report what they did", async () => {
  await focus("name");
  await press("fill");
  expect(await label("write-result", 'Last write: applied "Ada Lovelace" 12-12')).toBe('Last write: applied "Ada Lovelace" 12-12');
  expect(await app.nativeText("name")).toBe("Ada Lovelace");
  await press("selectFirst");
  expect(await label("write-result", 'Last write: applied "Ada Lovelace" 0-3')).toBe('Last write: applied "Ada Lovelace" 0-3');
  await press("clear");
  expect(await label("write-result", 'Last write: applied "" 0-0')).toBe('Last write: applied "" 0-0');
  expect(await app.nativeText("name")).toBe("");
});

test("a JS write is refused when the user typed after what JS last saw", async () => {
  await focus("name");
  // JS blocks for 2 s, then writes; the typing lands meanwhile, unseen by JS. The typing waits
  // for the tap to reach JS: typed before it, JS would have seen it, and the write would go in.
  await press("block-write", { wait: false });
  await new Promise((resolve) => setTimeout(resolve, 500));
  await app.typeText("zz", { wait: false });
  expect(await label("write-result", 'Last write: refused "zz" 2-2')).toBe('Last write: refused "zz" 2-2');
  expect(await app.nativeText("name")).toBe("zz");
});

test("readText reads the UI side's state", async () => {
  await focus("plain");
  await app.typeText("hello");
  await press("plain-read");
  expect(await label("plain-read-out", '"hello" 5-5')).toBe('"hello" 5-5');
});

test("a field following the server: takes its changes, keeps edits, reports conflicts", async () => {
  await app.reveal("server-name");
  expect(await app.nativeText("server-name")).toBe("Ada");
  // Not edited: the server's change goes in.
  await press("server-change");
  expect(await label("server-state", 'base "Grace" · text "Grace" · clean')).toBe('base "Grace" · text "Grace" · clean');
  expect(await app.nativeText("server-name")).toBe("Grace");
  // Edited: the server's next change is a conflict, and the edit stays.
  await focus("server-name");
  await app.typeText("!");
  await press("server-change");
  expect(await label("server-state", 'base "Grace" · text "Grace!" · edited · conflict "Edsger"')).toBe('base "Grace" · text "Grace!" · edited · conflict "Edsger"');
  expect(await app.nativeText("server-name")).toBe("Grace!");
  await press("server-accept");
  expect(await label("server-state", 'base "Edsger" · text "Edsger" · clean')).toBe('base "Edsger" · text "Edsger" · clean');
  expect(await app.nativeText("server-name")).toBe("Edsger");
  // Saved with a trailing space: the server trims it, and the field takes the trimmed text.
  await focus("server-name");
  await app.typeText(" W ");
  await press("server-save");
  expect(await label("server-state", 'base "Edsger W" · text "Edsger W" · clean')).toBe('base "Edsger W" · text "Edsger W" · clean');
  expect(await app.nativeText("server-name")).toBe("Edsger W");
});

test("showing a password keeps its text and cursor", async () => {
  await focus("password");
  await app.typeText("secret");
  await press("password-read");
  expect(await label("password-read-out", '"secret" 6-6')).toBe('"secret" 6-6');
  await press("show-password");
  await press("password-read");
  // The same text and cursor, and native shows it now.
  expect(await label("password-read-out", '"secret" 6-6')).toBe('"secret" 6-6');
  expect(await app.nativeText("password")).toBe("secret");
});

test("a one-time code: six boxes over one hidden input", async () => {
  // A tap on the third box lands on the input over the boxes.
  await focus("otp-box-2");
  await app.typeText("12a3");
  expect(await label("otp-js", "Enter the code (3/6)")).toBe("Enter the code (3/6)");
  for (const [i, digit] of ["1", "2", "3", ""].entries()) expect((await app.query(`otp-digit-${i}`)).text ?? "").toBe(digit);
  // A tap on the first box doesn't move the cursor: the next digit goes in the fourth.
  const [x, y, , height] = (await app.reveal("otp-box-0")).rect!;
  await app.tapAt(x + 8, y + height / 2, { wait: false });
  await app.idle();
  await app.typeText("45678");
  expect(await label("otp-js", "Verifying 123456…")).toBe("Verifying 123456…");
  expect(await app.nativeText("otp")).toBe("123456");
  for (const [i, digit] of ["1", "2", "3", "4", "5", "6"].entries()) expect((await app.query(`otp-digit-${i}`)).text).toBe(digit);
  await press("otp-clear");
  expect(await label("otp-js", "Enter the code (0/6)")).toBe("Enter the code (0/6)");
  expect(await app.nativeText("otp")).toBe("");
});

test("setSelection moves the cursor in a multiline input", async () => {
  await focus("notes");
  await app.typeText("one two");
  await press("selectAll");
  expect((await app.waitFor("notesInfo", (n) => n.text.endsWith("0–7"))).text).toContain("0–7");
  await press("cursorStart");
  expect((await app.waitFor("notesInfo", (n) => n.text.endsWith("cursor at 0"))).text).toContain("cursor at 0");
});
