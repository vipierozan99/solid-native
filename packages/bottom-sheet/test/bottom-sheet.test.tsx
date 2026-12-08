import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { installTestUIThread, type TestUIThread } from "@vipierozan99/solid-native-animated/testing";
import { Text } from "@vipierozan99/solid-native-core";
import { BottomSheet, type BottomSheetHandle } from "@vipierozan99/solid-native-bottom-sheet";

const ROOT = 51;
let fabric: FakeFabric;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUIThread();
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

/** The container laid out at 800 high, as native reports it. */
async function layout(height = 800): Promise<void> {
  fabric.dispatchEvent(fabric.findByTestID(ROOT, "bs"), "topLayout", { layout: { x: 0, y: 0, width: 400, height } });
  await nextCommit();
}

/** The sheet's translateY, as the UI thread last applied it. */
function translateY(): number | undefined {
  const tag = fabric.findByTestID(ROOT, "bs-sheet").tag;
  let value: number | undefined;
  for (const batch of ui.applied) {
    for (const update of batch.updates) {
      const transform = update.tag === tag ? (update.props.transform as { translateY?: number }[] | undefined) : undefined;
      if (transform) value = transform[0]!.translateY;
    }
  }
  return value;
}

describe("BottomSheet", () => {
  it("rests at its first snap point once laid out, sized to its highest", async () => {
    await mount(() => (
      <BottomSheet testID="bs" snapPoints={[200, "50%"]}>
        <Text>Hi</Text>
      </BottomSheet>
    ));
    await layout();
    ui.frames();
    expect(translateY()).toBe(600);
    expect(fabric.findByTestID(ROOT, "bs-sheet").props.height).toBe(400 + 200);
  });

  it("springs to a snap point and tells JS where it settled", async () => {
    let sheet!: BottomSheetHandle;
    const changes: number[] = [];
    await mount(() => (
      <BottomSheet testID="bs" snapPoints={[200, 600]} ref={(h) => (sheet = h)} onChange={(i) => changes.push(i)} />
    ));
    await layout();
    sheet.snapToIndex(1);
    await nextCommit();
    ui.frames(200);
    await nextCommit();
    expect(translateY()).toBeCloseTo(200, 0);
    expect(changes).toEqual([1]);
    sheet.close();
    await nextCommit();
    ui.frames(200);
    await nextCommit();
    expect(translateY()).toBeCloseTo(800, 0);
    expect(changes).toEqual([1, -1]);
  });

  it("starts closed at index -1, and its backdrop takes touches only when open", async () => {
    let sheet!: BottomSheetHandle;
    await mount(() => <BottomSheet testID="bs" index={-1} snapPoints={[300]} backdrop ref={(h) => (sheet = h)} />);
    await layout();
    ui.frames();
    expect(translateY()).toBe(800);
    expect(fabric.findByTestID(ROOT, "bs-backdrop").props.pointerEvents).toBe("none");
    sheet.expand();
    await nextCommit();
    ui.frames(200);
    await nextCommit();
    expect(translateY()).toBeCloseTo(500, 0);
    expect(fabric.findByTestID(ROOT, "bs-backdrop").props.pointerEvents).toBe("auto");
  });
});
