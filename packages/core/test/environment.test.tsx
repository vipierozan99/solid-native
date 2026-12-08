import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit, setColorScheme, setDimensions } from "@vipierozan99/solid-native-renderer/testing";
import { colorScheme, fontScale, Text, View, windowDimensions } from "@vipierozan99/solid-native-core";

const ROOT = 41;
let fabric: FakeFabric;
let dispose: (() => void) | undefined;
const metrics = (width: number, fontScale = 1) => ({ width, height: 800, scale: 2, fontScale });

beforeEach(() => {
  fabric = new FakeFabric().install();
  setDimensions({ window: metrics(400), screen: metrics(400) });
  setColorScheme("light");
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

describe("environment signals", () => {
  it("update the styles that read them, in place", async () => {
    let renders = 0;
    dispose = render(() => {
      renders++;
      return (
        <View testID="box" style={{ padding: windowDimensions().width > 600 ? 24 : 12, backgroundColor: colorScheme() === "dark" ? "black" : "white" }}>
          <Text style={{ fontSize: 14 * fontScale() }}>Hi</Text>
        </View>
      );
    }, ROOT);
    await nextCommit();
    const box = () => fabric.findByTestID(ROOT, "box");
    expect(box().props.padding).toBe(12);
    expect(box().props.backgroundColor).toBe(0xffffffff | 0);

    setDimensions({ window: metrics(800, 1.5), screen: metrics(800, 1.5) });
    await nextCommit();
    expect(box().props.padding).toBe(24);
    expect(fabric.findAll(ROOT, (node) => node.viewName === "RCTText")[0]!.props.fontSize).toBe(21);

    setColorScheme("dark");
    await nextCommit();
    expect(box().props.backgroundColor).toBe(0xff000000 | 0);
    expect(renders).toBe(1);
  });

  it("ignores a change that leaves the values as they were", async () => {
    let reads = 0;
    dispose = render(() => <View testID="box" style={{ width: (reads++, windowDimensions().width) }} />, ROOT);
    await nextCommit();
    setDimensions({ window: metrics(400), screen: metrics(400) });
    await nextCommit();
    expect(reads).toBe(1);
  });
});
