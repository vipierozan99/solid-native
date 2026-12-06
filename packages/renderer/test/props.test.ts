import { describe, expect, it } from "vitest";
import { flattenStyle, processColor, toNativeStyleValue, toNativeValue } from "../src/props";

describe("processColor", () => {
  it("returns signed ARGB like RN's Android path", () => {
    expect(processColor("red")).toBe(0xffff0000 | 0);
    expect(processColor("#00ff0080")).toBe(0x8000ff00 | 0);
    expect(processColor("rgba(0, 0, 255, 0.5)")).toBe(0x800000ff | 0);
    expect(processColor("transparent")).toBe(0);
  });

  it("gives the same result from its cache, past its size too", () => {
    expect(processColor("#336699")).toBe(processColor("#336699"));
    for (let i = 0; i < 600; i++) expect(processColor(`rgba(${i % 256}, 0, 0, 1)`)).toBe((0xff000000 | ((i % 256) << 16)) | 0);
    expect(processColor("#336699")).toBe(0xff336699 | 0);
    expect(processColor("not-a-color")).toBeNull();
    expect(processColor("not-a-color")).toBeNull();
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

describe("toNativeStyleValue", () => {
  it("converts CSS-like strings as RN's view config does", () => {
    expect(toNativeStyleValue("boxShadow", "4px 4px 6px red")).toEqual([
      { offsetX: 4, offsetY: 4, blurRadius: 6, color: 0xffff0000 | 0 },
    ]);
    expect(toNativeStyleValue("filter", "blur(3px) grayscale(1)")).toEqual([{ blur: 3 }, { grayscale: 1 }]);
    expect(toNativeStyleValue("transform", "rotate(20deg) scale(0.8)")).toEqual([{ rotate: "20deg" }, { scale: 0.8 }]);
    expect(toNativeStyleValue("aspectRatio", "16/9")).toBeCloseTo(16 / 9);
    expect(toNativeStyleValue("fontVariant", "small-caps tabular-nums")).toEqual(["small-caps", "tabular-nums"]);
    expect(toNativeStyleValue("transformOrigin", "top left")).toEqual([0, 0, 0]);
    const gradient = toNativeStyleValue("backgroundImage", "linear-gradient(red, blue)") as { type: string; colorStops: { color: number }[] }[];
    expect(gradient[0]!.type).toBe("linear-gradient");
    expect(gradient[0]!.colorStops.map((stop) => stop.color)).toEqual([0xffff0000 | 0, 0xff0000ff | 0]);
  });

  it("leaves values native reads as they are, and converts colors", () => {
    const transform = [{ rotate: "20deg" }];
    expect(toNativeStyleValue("transform", transform)).toBe(transform);
    expect(toNativeStyleValue("aspectRatio", 2)).toBe(2);
    expect(toNativeStyleValue("backgroundColor", "red")).toBe(0xffff0000 | 0);
    expect(toNativeStyleValue("padding", 8)).toBe(8);
    expect(toNativeStyleValue("filter", undefined)).toBeNull();
  });
});

describe("processColor with platform colors", () => {
  it("passes PlatformColor objects to native as RN does", () => {
    expect(processColor({ resource_paths: ["?attr/colorAccent"] })).toEqual({ resource_paths: ["?attr/colorAccent"] });
  });
});
