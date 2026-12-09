import { describe, expect, it } from "vitest";
import { carryCursor, chain, filter, mask, maxLength, upperCase, type TextControl, type TextState } from "@vipierozan99/solid-native-core";
import { diffEdit, resolveControl } from "../src/text-control";

const at = (text: string, cursor = text.length, composing: TextState["composing"] = null): TextState => ({
  text,
  selection: { start: cursor, end: cursor },
  composing,
});

/** Runs `control` on typing `next` over `prev`, as the input would: the text and cursor shown. */
const run = (control: TextControl, next: TextState, prev: TextState = at("")) => {
  const out = resolveControl(next, control(next, prev, { source: "keyboard" }));
  return `${out.text.slice(0, out.selection.start)}|${out.text.slice(out.selection.start)}`;
};

describe("carryCursor", () => {
  it("keeps the index when the length is the same", () => {
    expect(carryCursor("abc", "ABC", 2)).toBe(2);
  });
  it("keeps the unchanged start, the distance from an unchanged end, and goes to the end of a changed middle", () => {
    expect(carryCursor("12a34", "1234", 3)).toBe(2);
    expect(carryCursor("12a34", "1234", 1)).toBe(1);
    expect(carryCursor("12a34", "1234", 4)).toBe(3);
    expect(carryCursor("hello", "hello world", 5)).toBe(5);
  });
});

describe("controllers", () => {
  it("filter drops what doesn't match and keeps the cursor where the character would have been", () => {
    expect(run(filter(/[0-9]/), at("12a34", 3))).toBe("12|34");
  });

  it("upperCase waits for the keyboard's word in progress", () => {
    expect(run(upperCase, at("abc"))).toBe("ABC|");
    expect(run(upperCase, at("abc", 3, { start: 0, end: 3 }))).toBe("abc|");
  });

  it("maxLength drops what goes over from just before the cursor", () => {
    expect(run(maxLength(4), at("abXYcd", 4), at("abcd", 2))).toBe("ab|cd");
    expect(run(maxLength(() => 3), at("abcd"))).toBe("abc|");
    expect(run(maxLength(4), at("abc"))).toBe("abc|");
  });

  it("chain runs each on what the one before left", () => {
    expect(run(chain(filter(/[a-z]/i), upperCase, maxLength(3)), at("a1b2c3d"))).toBe("ABC|");
  });

  describe("mask", () => {
    const phone = mask("(999) 999-9999");
    it("formats as typed, and keeps the cursor among the digits", () => {
      expect(run(phone, at("5"))).toBe("(5|");
      expect(run(phone, at("5551234567"))).toBe("(555) 123-4567|");
      expect(run(phone, at("(555) 1234", 10), at("(555) 123", 9))).toBe("(555) 123-4|");
    });
    it("types in the middle", () => {
      // "9" typed after the first digit of "(555) 123".
      expect(run(phone, at("(5955) 123", 3), at("(555) 123", 2))).toBe("(59|5) 512-3");
    });
    it("drops what fits no slot", () => {
      expect(run(phone, at("55a5", 4))).toBe("(555|");
    });
    it("deletes the digit before a separator that Backspace removed", () => {
      // Backspace after "(555) " removed " ": the 5 before ")" goes.
      expect(run(phone, at("(555)123", 5), at("(555) 123", 6))).toBe("(55|1) 23");
    });
    it("unmasks", () => {
      expect(phone.unmask("(555) 123-4567")).toBe("5551234567");
    });

    const selected = (text: string, start: number, end: number): TextState => ({ text, selection: { start, end }, composing: null });
    const resolved = (next: TextState, prev: TextState) => resolveControl(next, phone(next, prev, { source: "keyboard" }));

    it("leaves a selection made on its text alone (select all, a drag of the handles)", () => {
      expect(resolved(selected("(123) 456-7890", 0, 14), at("(123) 456-7890", 14))).toEqual({
        text: "(123) 456-7890",
        selection: { start: 0, end: 14 },
      });
      expect(resolved(selected("(123) 456-7890", 1, 9), at("(123) 456-7890", 0)).selection).toEqual({ start: 1, end: 9 });
    });

    it("puts what's typed over a selection in its place", () => {
      // "456" selected in "(123) 456-7890", and a 9 typed over it.
      expect(run(phone, at("(123) 9-7890", 7), selected("(123) 456-7890", 6, 9))).toBe("(123) 9|78-90");
    });

    it("drops a country code when there's more than the slots hold", () => {
      expect(run(phone, at("+1 (555) 123-4567"))).toBe("(555) 123-4567|");
      expect(run(phone, at("+15551234567"))).toBe("(555) 123-4567|");
      expect(run(phone, at(" +1 555.123.4567"))).toBe("(555) 123-4567|");
      // Pasted over the whole field, the cursor after it.
      expect(run(phone, at("+1 (555) 987-6543"), at("(555) 123-4567", 14))).toBe("(555) 987-6543|");
      // A code of 2 digits, a number of 10: both go in fine.
      expect(run(phone, at("+44 7946 095812"))).toBe("(794) 609-5812|");
      // Fits: nothing's dropped (the "+" isn't a slot).
      expect(run(phone, at("+555"))).toBe("(555|");
      // A pattern with its own "+" keeps it.
      expect(run(mask("+9 (999) 999-9999"), at("+15551234567"))).toBe("+1 (555) 123-4567|");
    });

    it("puts the cursor at the end when more was before it than the slots hold", () => {
      expect(run(phone, at("(123) 456-7890+1 (555) 123-4567"), at("(123) 456-7890"))).toBe("(123) 456-7890|");
      expect(run(phone, at("1 (555) 123-4567"), at(""))).toBe("(155) 512-3456|");
    });
  });

  describe("emoji (two UTF-16 units)", () => {
    it("maxLength never keeps half of one", () => {
      expect(run(maxLength(3), at("ab😀"), at("ab"))).toBe("ab|");
      expect(run(maxLength(4), at("ab😀c"), at("ab😀"))).toBe("ab😀|");
      expect(run(maxLength(5), at("😀😀😀"), at("😀😀"))).toBe("😀😀|");
      expect(run(maxLength(4), at("😀😀😀", 2), at("😀😀", 0))).toBe("|😀😀");
    });

    it("filter tests whole characters", () => {
      expect(run(filter(/[a-z]|\p{Extended_Pictographic}/u), at("a😀1b"))).toBe("a😀b|");
      expect(run(filter(/[a-z]/), at("a😀b"))).toBe("ab|");
    });
  });
});

describe("diffEdit", () => {
  it("is the part that differs", () => {
    expect(diffEdit("abc", "abc")).toBeNull();
    expect(diffEdit("ac", "abc")).toEqual({ start: 1, end: 1, text: "b" });
    expect(diffEdit("abc", "ac")).toEqual({ start: 1, end: 2, text: "" });
    expect(diffEdit("(555) 1", "(555) 12")).toEqual({ start: 7, end: 7, text: "2" });
    expect(diffEdit("", "xyz")).toEqual({ start: 0, end: 0, text: "xyz" });
    expect(diffEdit("aa", "aaa")).toEqual({ start: 2, end: 2, text: "a" });
  });

  it("doesn't split a surrogate pair", () => {
    // 😀 and 😃 share their high surrogate.
    expect(diffEdit("a😀b", "a😃b")).toEqual({ start: 1, end: 3, text: "😃" });
  });
});
