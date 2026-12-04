import { describe, expect, it } from "vitest";
import { flattenStyle, processColor, toNativeValue } from "../src/props";

describe("processColor", () => {
  it("returns signed ARGB like RN's Android path", () => {
    expect(processColor("red")).toBe(0xffff0000 | 0);
    expect(processColor("#00ff0080")).toBe(0x8000ff00 | 0);
    expect(processColor("rgba(0, 0, 255, 0.5)")).toBe(0x800000ff | 0);
    expect(processColor("transparent")).toBe(0);
  });

  it("returns null for values it can't parse", () => {
    expect(processColor("not-a-color")).toBeNull();
    expect(processColor({})).toBeNull();
  });
});

describe("flattenStyle", () => {
  it("merges nested arrays left to right and skips falsy entries", () => {
    expect(flattenStyle([{ a: 1, b: 1 }, false, null, [{ b: 2 }, undefined, { c: 3 }]])).toEqual({ a: 1, b: 2, c: 3 });
  });
});

describe("toNativeValue", () => {
  it("processes color keys only, maps functions to true and missing values to null", () => {
    expect(toNativeValue("color", "blue")).toBe(0xff0000ff | 0);
    expect(toNativeValue("testID", "blue")).toBe("blue");
    expect(toNativeValue("onLayout", () => {})).toBe(true);
    expect(toNativeValue("width", undefined)).toBeNull();
  });
});
