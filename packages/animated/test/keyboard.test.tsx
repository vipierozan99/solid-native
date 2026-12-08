import { createRoot } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { KeyboardAvoidingView, Text, View } from "@vipierozan99/solid-native-core";
import { createUIMemo } from "../src/core";
import { keyboardHeight, keyboardProgress, KeyboardProvider } from "../src/keyboard";
import { installTestUIThread, type TestUIThread } from "../src/testing";

const ROOT = 13;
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
  await tick();
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function lastApplied(tag: number, key: string): unknown {
  for (let i = ui.applied.length - 1; i >= 0; i--) {
    for (const update of ui.applied[i]!.updates) if (update.tag === tag && key in update.props) return update.props[key];
  }
  return undefined;
}

const provider = () => fabric.findAll(ROOT, (node) => node.viewName === "KeyboardControllerView")[0]!;

async function keyboardAt(height: number, progress: number): Promise<void> {
  ui.emit(provider().tag, "topKeyboardMove", { height, progress, duration: 250, target: -1 });
  await tick();
}

describe("KeyboardProvider", () => {
  it("mounts the native view, edge to edge, listening for Android's keyboard frames on the UI thread", async () => {
    await mount(() => <KeyboardProvider><View /></KeyboardProvider>);
    expect(provider().props).toMatchObject({ flex: 1, enabled: true, statusBarTranslucent: true, navigationBarTranslucent: true, preserveEdgeToEdge: true });
    const types = ui.listening.filter(([op, tag]) => op === "listen" && tag === provider().tag).map(([, , type]) => type);
    expect(types.sort()).toEqual(["topKeyboardMove", "topKeyboardMoveEnd", "topKeyboardMoveInteractive"]);
  });

  it("gives the keyboard's height and progress as UI values, frame by frame", async () => {
    await mount(() => (
      <KeyboardProvider>
        {(() => {
          const height = keyboardHeight();
          const progress = keyboardProgress();
          return <View testID="bar" style={{ opacity: progress, transform: [{ translateY: createUIMemo(() => -height()) }] }} />;
        })()}
      </KeyboardProvider>
    ));
    const bar = fabric.findByTestID(ROOT, "bar");
    await keyboardAt(120, 0.4);
    expect(lastApplied(bar.tag, "opacity")).toBe(0.4);
    expect(lastApplied(bar.tag, "transform")).toEqual([{ translateY: -120 }]);
    await keyboardAt(300, 1);
    expect(lastApplied(bar.tag, "transform")).toEqual([{ translateY: -300 }]);
  });

  it("is one value for the app: the same below a provider, and with no owner at all (after an await)", async () => {
    let inside: unknown;
    await mount(() => <KeyboardProvider>{(() => ((inside = keyboardHeight()), <View />))()}</KeyboardProvider>);
    await Promise.resolve();
    expect(keyboardHeight()).toBe(inside);
    expect(createRoot(() => keyboardProgress())).toBe(keyboardProgress());
  });
});

describe("KeyboardAvoidingView below a KeyboardProvider", () => {
  async function mountAvoiding(behavior: "padding" | "height" | "position") {
    await mount(() => (
      <KeyboardProvider>
        <KeyboardAvoidingView testID="kav" behavior={behavior} keyboardVerticalOffset={10} contentContainerStyle={{ flex: 1 }} style={{ flex: 1 }}>
          <Text>Form</Text>
        </KeyboardAvoidingView>
      </KeyboardProvider>
    ));
    const kav = fabric.findByTestID(ROOT, "kav");
    // The window is 800 high; the view ends at 700, 100 above the window's bottom.
    fabric.setLayout(kav, { x: 0, y: 0, width: 400, height: 600, pageX: 0, pageY: 100 });
    fabric.dispatchEvent(kav, "topLayout", { layout: { x: 0, y: 0, width: 400, height: 600 } });
    await nextCommit();
    await tick();
    return kav;
  }

  it("pads by what the keyboard covers, on each keyboard frame", async () => {
    const kav = await mountAvoiding("padding");
    expect(kav.props).not.toHaveProperty("behavior");
    expect(kav.props).not.toHaveProperty("keyboardVerticalOffset");
    await keyboardAt(50, 0.2);
    expect(lastApplied(kav.tag, "paddingBottom")).toBe(0);
    await keyboardAt(200, 0.7);
    expect(lastApplied(kav.tag, "paddingBottom")).toBe(90);
    await keyboardAt(300, 1);
    expect(lastApplied(kav.tag, "paddingBottom")).toBe(190);
    await keyboardAt(0, 0);
    expect(lastApplied(kav.tag, "paddingBottom")).toBe(0);
  });

  it("shrinks with height, and moves its content with position", async () => {
    const shrinking = await mountAvoiding("height");
    await keyboardAt(300, 1);
    expect(lastApplied(shrinking.tag, "marginBottom")).toBe(190);
    dispose?.();

    const moving = await mountAvoiding("position");
    await keyboardAt(300, 1);
    const content = fabric.findAll(ROOT, (node) => node.viewName === "RCTView" && node.props.flex === 1 && node.tag !== moving.tag)[0]!;
    expect(lastApplied(content.tag, "transform")).toEqual([{ translateY: -190 }]);
  });
});
