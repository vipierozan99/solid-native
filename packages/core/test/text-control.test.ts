import { describe, expect, it } from "vitest";
import { carryCursor, chain, filter, mask, maxLength, upperCase, type TextControl, type TextState } from "@vipierozan99/solid-native-core";
import { resolveControl } from "../src/text-control";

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
  });
});
