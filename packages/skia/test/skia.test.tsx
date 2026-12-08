import { skia } from "./fake";
import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { installTestUIThread, type TestUIThread } from "@vipierozan99/solid-native-animated/testing";
import { createUIMemo, createUIValue, withTiming, type UIValue } from "@vipierozan99/solid-native-animated";
import { BackdropBlur, Blur, Canvas, Circle, Group, Mask, Paint, Path, Rect, Text } from "@vipierozan99/solid-native-skia";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

const ROOT = 31;
let fabric: FakeFabric;
let ui: TestUIThread;
let dispose: (() => void) | undefined;

beforeEach(() => {
  fabric = new FakeFabric().install();
  ui = installTestUIThread();
  skia.views.clear();
  skia.updates.length = 0;
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

async function mount(app: () => unknown): Promise<void> {
  dispose = render(app as never, ROOT);
  await nextCommit();
}

const calls = (method: string) => skia.recording().calls.filter((call) => call[0] === method);

describe("Canvas", () => {
  it("renders Skia's native view, found by its native id, and records the scene with Skia's recorder", async () => {
    await mount(() => (
      <Canvas testID="canvas" style={{ width: 100, height: 80 }}>
        <Group
          layer={
            <Paint opacity={0.5}>
              <Blur blur={2} />
            </Paint>
          }
        >
          <Circle cx={10} cy={20} r={5} color="red" />
        </Group>
      </Canvas>
    ));
    const view = fabric.findByTestID(ROOT, "canvas");
    expect(view.viewName).toBe("SkiaPictureView");
    expect(view.props).toMatchObject({ width: 100, height: 80, collapsable: false });
    expect(skia.views.has(Number(view.props.nativeID))).toBe(true);
    expect(skia.recording().calls).toEqual([
      ["saveGroup"],
      ["savePaint", { opacity: 0.5 }, true],
      ["pushImageFilter", "skBlurImageFilter", { mode: "decal", blur: 2 }],
      ["restorePaintDeclaration"],
      ["saveLayer"],
      ["saveGroup"],
      ["saveGroup"],
      ["savePaint", { color: "red" }, false],
      ["materializePaint"],
      ["drawCircle", { cx: 10, cy: 20, r: 5, color: "red" }],
      ["restorePaint"],
      ["restoreGroup"],
      ["restoreGroup"],
      ["restoreCTM"],
      ["restoreGroup"],
    ]);
  });

  it("applies react-native-skia's component defaults", async () => {
    await mount(() => (
      <Canvas>
        <Path path="M0 0 L10 10" />
        <Text text="hi" font={null} />
      </Canvas>
    ));
    expect(calls("drawPath")[0]![1]).toMatchObject({ path: "M0 0 L10 10", start: 0, end: 1 });
    expect(calls("drawText")[0]![1]).toMatchObject({ text: "hi", x: 0, y: 0 });
  });

  it("records again when a prop or a child changes, and hands the view the new recording", async () => {
    const [radius, setRadius] = createSignal(5);
    const [more, setMore] = createSignal(false);
    await mount(() => (
      <Canvas>
        <Circle cx={0} cy={0} r={radius()} />
        <Show when={more()}>
          <Rect x={0} y={0} width={4} height={4} />
        </Show>
      </Canvas>
    ));
    const first = skia.recording();
    setRadius(9);
    flush();
    await nextCommit();
    expect(skia.recording()).not.toBe(first);
    expect(calls("drawCircle")[0]![1]).toMatchObject({ r: 9 });
    setMore(true);
    flush();
    await nextCommit();
    expect(calls("drawRect")).toHaveLength(1);
  });

  it("warns about children that aren't Skia elements", async () => {
    allowDiagnostics("SN_INVALID_CANVAS_CHILD");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await mount(() => <Canvas>{"text"}</Canvas>);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Only Skia elements go in a Canvas, got "text"/));
    warn.mockRestore();
  });

  it("draws a mask and a backdrop blur as react-native-skia arranges them", async () => {
    await mount(() => (
      <Canvas>
        <Mask mask={<Circle cx={5} cy={5} r={5} />}>
          <Rect x={0} y={0} width={10} height={10} />
        </Mask>
        <BackdropBlur blur={4} />
      </Canvas>
    ));
    const methods = skia.recording().calls.map((call) => call[0]);
    expect(methods).toContain("saveLayer");
    expect(calls("savePaint").some((call) => (call[1] as { blendMode?: string }).blendMode === "dstIn")).toBe(true);
    expect(calls("saveBackdropFilter")).toHaveLength(1);
  });
});

describe("UI values", () => {
  it("are recorded as Skia's animated values, and their changes reach the view from the UI thread without a new recording", async () => {
    let r!: UIValue<number>;
    await mount(() => {
      r = createUIValue(5);
      return (
        <Canvas>
          <Circle cx={0} cy={0} r={r} color="red" />
        </Canvas>
      );
    });
    const recording = skia.recording();
    expect(calls("drawCircle")[0]![1]).toMatchObject({ r: { shared: "variable0", value: 5 } });
    r.set(withTiming(20, { duration: 32 }));
    await nextCommit();
    ui.frames();
    expect(skia.recording()).toBe(recording);
    expect(skia.values()).toEqual([20]);
    expect(skia.updates.length).toBeGreaterThan(2);
  });

  it("are recorded at their current values, read from the UI thread", async () => {
    let x!: UIValue<number>;
    const [shown, setShown] = createSignal(false);
    await mount(() => {
      x = createUIValue(0);
      return (
        <Show when={shown()}>
          <Canvas>
            <Circle cx={x} cy={0} r={1} />
          </Canvas>
        </Show>
      );
    });
    x.set(withTiming(100, { duration: 32 }));
    await nextCommit();
    ui.frames();
    setShown(true);
    flush();
    await nextCommit();
    expect(calls("drawCircle")[0]![1]).toMatchObject({ cx: { shared: "variable0", value: 100 } });
  });

  it("inside a prop's array or object make that prop one UI memo", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(10);
      const doubled = createUIMemo(() => x() * 2);
      return (
        <Canvas>
          <Group transform={[{ translateX: x }, { scale: 2 }]}>
            <Circle cx={doubled} cy={0} r={1} />
          </Group>
        </Canvas>
      );
    });
    const group = skia.recording().calls.find((call) => call[0] === "saveCTM")!;
    expect(group[1]).toMatchObject({ transform: { shared: "variable0", value: [{ translateX: 10 }, { scale: 2 }] } });
    x.set(15);
    await nextCommit();
    ui.frames();
    expect(skia.values()).toEqual([[{ translateX: 15 }, { scale: 2 }], 30]);
  });

  it("stop reaching the view when the canvas goes", async () => {
    const [shown, setShown] = createSignal(true);
    let r!: UIValue<number>;
    await mount(() => {
      r = createUIValue(1);
      return (
        <Show when={shown()}>
          <Canvas>
            <Circle cx={0} cy={0} r={r} />
          </Canvas>
        </Show>
      );
    });
    setShown(false);
    flush();
    await nextCommit();
    const before = skia.updates.length;
    r.set(3);
    await nextCommit();
    ui.frames();
    expect(skia.updates.length).toBe(before);
    expect(ui.graph.size.watchers).toBe(0);
  });
});
