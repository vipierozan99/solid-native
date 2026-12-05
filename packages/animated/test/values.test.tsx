import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@solid-native/renderer";
import { FakeFabric, nextCommit } from "@solid-native/renderer/testing";
import { View } from "@solid-native/core";
import { createUIMemo, createUIValue, toJS, toUI, type UIValue } from "../src/core";
import { Easing, withDelay, withSpring, withTiming } from "../src/animations";
import { interpolate, interpolateColor, parseColor, processColorUI } from "../src/colors";
import { installTestUIThread, type TestUIThread } from "../src/testing";

const ROOT = 11;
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

/** Lets microtasks and the next JS task (scheduleOnRN in the app) run. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The last value applied for `key`. */
function lastApplied(key: string): unknown {
  for (let i = ui.applied.length - 1; i >= 0; i--) {
    for (const update of ui.applied[i]!.updates) if (key in update.props) return update.props[key];
  }
  return undefined;
}

describe("toJS", () => {
  it("mirrors a UI memo into a JS signal, asynchronously, and stops when disposed", async () => {
    const [shown, setShown] = createSignal(true);
    let x!: UIValue<number>;
    let seen!: () => number | undefined;
    await mount(() => {
      x = createUIValue(1);
      return (
        <Show when={shown()}>
          {(() => {
            const doubled = createUIMemo(() => {
              "worklet";
              return x() * 2;
            });
            seen = toJS(doubled, -1);
            return <View />;
          })()}
        </Show>
      );
    });
    expect(seen()).toBe(-1);
    await tick();
    expect(seen()).toBe(2);

    ui.run(() => x.set(5));
    await tick();
    await tick();
    expect(seen()).toBe(10);
    expect(ui.graph.size.watchers).toBe(1);

    fabric.runTask(() => {
      setShown(false);
      flush();
    });
    expect(ui.graph.size.watchers).toBe(0);
    ui.run(() => x.set(7));
    await tick();
    await tick();
    expect(seen()).toBe(10);
  });
});

describe("animations", () => {
  it("runs withTiming on the UI thread, a step per frame, and calls back when done", async () => {
    let x!: UIValue<number>;
    const finished: boolean[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    ui.run(() => x.set(withTiming(1, { duration: 160, easing: Easing.linear }, (done) => void finished.push(done))));
    ui.frame(); // the first frame fixes the start time
    expect(lastApplied("opacity")).toBe(0);
    ui.frame(80);
    expect(lastApplied("opacity")).toBeCloseTo(0.5);
    expect(ui.frames()).toBe(5);
    expect(lastApplied("opacity")).toBe(1);
    expect(finished).toEqual([true]);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("starts an animation set from JS after the commit, and a plain set cancels it", async () => {
    let x!: UIValue<number>;
    const finished: boolean[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ transform: [{ translateX: x }] }} />;
    });
    fabric.runTask(() => {
      x.set(withTiming(100, { duration: 100 }, (done) => void finished.push(done)));
      flush();
    });
    expect(ui.graph.size.animating).toBe(1);
    ui.frame();
    ui.frame(50);
    expect(lastApplied("transform")).toEqual([{ translateX: 50 }]);
    ui.run(() => x.set(20));
    await tick();
    expect(finished).toEqual([false]);
    expect(lastApplied("transform")).toEqual([{ translateX: 20 }]);
    // The frame already requested runs once, with nothing left to step.
    ui.frames();
    expect(lastApplied("transform")).toEqual([{ translateX: 20 }]);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("settles withSpring on the target, overshooting when underdamped", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    ui.run(() => x.set(withSpring(100)));
    let max = 0;
    let count = 0;
    while (ui.graph.size.animating > 0 && count++ < 600) {
      ui.frame();
      max = Math.max(max, lastApplied("opacity") as number);
    }
    expect(count).toBeLessThan(600);
    expect(max).toBeGreaterThan(100);
    expect(lastApplied("opacity")).toBe(100);
  });

  it("holds through withDelay, and animates colors channel by channel", async () => {
    let color!: UIValue<string>;
    await mount(() => {
      color = createUIValue("#000000");
      return <View style={{ backgroundColor: color }} />;
    });
    expect(lastApplied("backgroundColor")).toBe(processColorUI("#000000"));
    ui.run(() => color.set(withDelay(100, withTiming("#ff0000", { duration: 100, easing: Easing.linear }))));
    ui.frame();
    ui.frame(50);
    expect(lastApplied("backgroundColor")).toBe(processColorUI("#000000"));
    ui.frame(100); // 50 ms into the timing
    expect(lastApplied("backgroundColor")).toBe(processColorUI("rgba(128, 0, 0, 1)"));
    ui.frames();
    expect(lastApplied("backgroundColor")).toBe(processColorUI("#ff0000"));
  });
});

describe("colors", () => {
  it("parses what normalizeColor parses", () => {
    expect(parseColor("#f00")).toBe(0xff0000ff);
    expect(parseColor("#f008")).toBe(0xff000088);
    expect(parseColor("#12345678")).toBe(0x12345678);
    expect(parseColor("rgb(255, 0, 0)")).toBe(0xff0000ff);
    expect(parseColor("rgba(0 128 255 / 50%)")).toBe(0x0080ff80);
    expect(parseColor("hsl(120, 100%, 50%)")).toBe(0x00ff00ff);
    expect(parseColor("rebeccapurple")).toBe(0x663399ff);
    expect(parseColor("transparent")).toBe(0);
    expect(parseColor("nope")).toBeNull();
    expect(processColorUI("#ff0000")).toBe(0xffff0000 | 0);
  });

  it("converts color strings from UI values in color keys only", async () => {
    let tint!: UIValue<string>;
    await mount(() => {
      tint = createUIValue("red");
      const label = toUI(() => "red");
      return <View style={{ backgroundColor: tint, nativeID: label } as never} />;
    });
    expect(lastApplied("backgroundColor")).toBe(0xffff0000 | 0);
    expect(lastApplied("nativeID")).toBe("red");
  });

  it("interpolates", () => {
    expect(interpolate(5, [0, 10], [0, 100])).toBe(50);
    expect(interpolate(20, [0, 10], [0, 100])).toBe(200);
    expect(interpolate(20, [0, 10], [0, 100], "clamp")).toBe(100);
    expect(interpolate(15, [0, 10, 20], [0, 100, 0])).toBe(50);
    expect(interpolateColor(0.5, [0, 1], ["#000000", "#ffffff"])).toBe("rgba(128, 128, 128, 1)");
  });
});
