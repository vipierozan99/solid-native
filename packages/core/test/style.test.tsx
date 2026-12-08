import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSignal } from "solid-js";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { PlatformColor, StyleSheet, View, type ViewStyle } from "@vipierozan99/solid-native-core";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 41;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

const box = () => fabric.findAll(ROOT, (node) => node.props.testID === "box")[0]!;

describe("StyleSheet", () => {
  it("create returns the styles it's given, frozen in dev", () => {
    const input = { row: { flexDirection: "row" }, label: { fontWeight: "600" } } as const;
    const styles = StyleSheet.create(input);
    expect(styles).toBe(input);
    expect(Object.isFrozen(styles.row)).toBe(true);
  });

  it("flatten merges arrays, later entries winning, and returns a lone style as is", () => {
    const a: ViewStyle = { padding: 4, margin: 2 };
    expect(StyleSheet.flatten(a)).toBe(a);
    expect(StyleSheet.flatten([a, false, [{ padding: 8 }, null]])).toEqual({ padding: 8, margin: 2 });
    expect(StyleSheet.flatten(null)).toBeUndefined();
  });

  it("compose returns one side when the other is falsy", () => {
    const a: ViewStyle = { padding: 4 };
    const b: ViewStyle = { margin: 2 };
    expect(StyleSheet.compose(a, null)).toBe(a);
    expect(StyleSheet.compose(undefined, b)).toBe(b);
    expect(StyleSheet.compose(a, b)).toEqual([a, b]);
  });

  it("has RN's constants", () => {
    expect(StyleSheet.absoluteFill).toEqual({ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 });
    expect(StyleSheet.absoluteFillObject).toBe(StyleSheet.absoluteFill);
    expect(StyleSheet.hairlineWidth).toBeGreaterThan(0);
  });
});

describe("style values", () => {
  it("sends converted CSS-like strings and platform colors to native", async () => {
    await mount(() => (
      <View testID="box" style={{ boxShadow: "1px 2px 3px red", backgroundColor: PlatformColor("?attr/colorAccent") }} />
    ));
    expect(box().props.boxShadow).toEqual([{ offsetX: 1, offsetY: 2, blurRadius: 3, color: 0xffff0000 | 0 }]);
    expect(box().props.backgroundColor).toEqual({ resource_paths: ["?attr/colorAccent"] });
  });

  it("warns once in dev about a function that isn't a UI value", async () => {
    allowDiagnostics("SN_STYLE_FUNCTION");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const [opacity] = createSignal(0.5);
    await mount(() => <View testID="box" style={{ opacity: opacity as never }} />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain("style.opacity is a function that isn't a UI value");
    warn.mockRestore();
  });

  it("setStyleAttributePreprocessor converts a key from then on", async () => {
    StyleSheet.setStyleAttributePreprocessor("fontFamily", (value) => `${value as string}-Bold`);
    await mount(() => <View testID="box" style={{ fontFamily: "Inter" } as ViewStyle} />);
    expect(box().props.fontFamily).toBe("Inter-Bold");
  });
});
