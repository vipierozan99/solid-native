import { createSignal, flush, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "@vipierozan99/solid-native-renderer";
import { FakeFabric, nextCommit } from "@vipierozan99/solid-native-renderer/testing";
import { View } from "@vipierozan99/solid-native-core";
import { createUIEffect, createUIMemo, createUIValue, readOnUI, runOnUISync, toJS, toUI, type UIValue } from "../src/core";
import { Easing, withDecay, withDelay, withRepeat, withSequence, withSpring, withTiming } from "../src/animations";
import { interpolate, interpolateColor, parseColor, processColorUI } from "../src/colors";
import { installTestUIThread, type TestUIThread } from "../src/testing";
import { allowDiagnostics } from "@vipierozan99/solid-native-testing";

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

describe("createUIEffect", () => {
  it("runs its worklet on the UI thread when what it read changes, in the animation's frames, until its owner goes", async () => {
    const [shown, setShown] = createSignal(true);
    const seen: number[] = [];
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      return (
        <Show when={shown()}>
          {(() => {
            createUIEffect(() => {
              "worklet";
              seen.push(x());
            });
            return <View />;
          })()}
        </Show>
      );
    });
    expect(seen).toEqual([0]);
    x.set(withTiming(100, { duration: 32, easing: Easing.linear }));
    await nextCommit();
    ui.frames();
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.at(-1)).toBe(100);
    const runs = seen.length;
    setShown(false);
    flush();
    await nextCommit();
    x.set(5);
    await nextCommit();
    ui.frames();
    expect(seen.length).toBe(runs);
    expect(ui.graph.size.watchers).toBe(0);
  });

  it("stops when its returned function is called", async () => {
    const seen: number[] = [];
    let x!: UIValue<number>;
    let stop!: () => void;
    await mount(() => {
      x = createUIValue(1);
      stop = createUIEffect(() => {
        "worklet";
        seen.push(x());
      });
      return <View />;
    });
    stop();
    x.set(2);
    await nextCommit();
    ui.frames();
    expect(seen).toEqual([1]);
  });
});

describe("runOnUISync", () => {
  it("returns what a worklet computed from UI values, even ones made in this task", async () => {
    let read!: () => number[];
    await mount(() => {
      const x = createUIValue(3);
      read = () => runOnUISync((k: number) => {
        "worklet";
        return [x() * k, createdLater()];
      }, 2);
      const createdLater = createUIMemo(() => x() + 1);
      return <View />;
    });
    expect(read()).toEqual([6, 4]);
  });
});

describe("readOnUI", () => {
  it("reads a UI value's or memo's current value from JS, and a set once its task commits", async () => {
    let x!: UIValue<number>;
    let doubled!: () => number;
    await mount(() => {
      x = createUIValue(3);
      doubled = createUIMemo(() => {
        "worklet";
        return x() * 2;
      });
      return <View />;
    });
    expect(readOnUI(x)).toBe(3);
    expect(readOnUI(doubled)).toBe(6);
    x.set(5);
    expect(readOnUI(x)).toBe(3);
    await nextCommit();
    expect(readOnUI(x)).toBe(5);
    expect(readOnUI(doubled)).toBe(10);
  });
});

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

  it("runs withSequence's parts one after another, calling each back", async () => {
    let x!: UIValue<number>;
    const seen: string[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    const linear = (to: number, name: string) =>
      withTiming(to, { duration: 100, easing: Easing.linear }, (done) => void seen.push(`${name} ${done}`));
    ui.run(() => x.set(withSequence(linear(10, "a"), linear(-10, "b"), linear(0, "c"))));
    ui.frame();
    ui.frame(50);
    expect(lastApplied("opacity")).toBeCloseTo(5);
    ui.frame(50); // a ends; b starts at this frame
    expect(lastApplied("opacity")).toBe(10);
    ui.frame(50);
    expect(lastApplied("opacity")).toBeCloseTo(0);
    expect(seen).toEqual(["a true"]);
    // Cancelled during b: b and c get false.
    ui.run(() => x.set(3));
    expect(seen).toEqual(["a true", "b false", "c false"]);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("stops a looping animation for good when its value is disposed", async () => {
    const [shown, setShown] = createSignal(true);
    const seen: boolean[] = [];
    await mount(() => (
      <Show when={shown()}>
        {(() => {
          const x = createUIValue(0);
          // Starts again whenever it ends, as a pulse does, and when cancelled too.
          const loop = (): unknown =>
            withTiming(1, { duration: 100 }, (done) => {
              seen.push(done);
              x.set(loop() as never);
            });
          ui.run(() => x.set(loop() as never));
          return <View style={{ opacity: x }} />;
        })()}
      </Show>
    ));
    ui.frame();
    expect(ui.graph.size.animating).toBe(1);
    setShown(false);
    flush();
    await nextCommit();
    expect(seen).toEqual([false]);
    expect(ui.graph.size.animating).toBe(0);
    // The frame already requested runs; nothing asks for another.
    ui.frames();
    expect(ui.frames()).toBe(0);
    expect(seen).toEqual([false]);
  });

  it("calls a sequence's part back once, when a part's callback replaces the animation", async () => {
    let x!: UIValue<number>;
    const seen: string[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    const a = withTiming(10, { duration: 100, easing: Easing.linear }, (done) => {
      seen.push(`a ${done}`);
      x.set(3);
    });
    const b = withTiming(0, { duration: 100, easing: Easing.linear }, (done) => void seen.push(`b ${done}`));
    ui.run(() => x.set(withSequence(a, b)));
    ui.frame();
    ui.frame(100); // a ends, and its callback cancels the rest
    expect(seen).toEqual(["a true", "b false"]);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("keeps an animation a finishing part's callback starts on the same value", async () => {
    let x!: UIValue<number>;
    const finished: boolean[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    const last = withTiming(10, { duration: 100, easing: Easing.linear }, () => {
      x.set(withTiming(50, { duration: 100, easing: Easing.linear }, (done) => void finished.push(done)));
    });
    ui.run(() => x.set(withSequence(last)));
    ui.frame();
    ui.frame(100); // the sequence ends; its part's callback started another animation
    expect(ui.graph.size.animating).toBe(1);
    expect(finished).toEqual([]);
    ui.frames();
    expect(lastApplied("opacity")).toBe(50);
    expect(finished).toEqual([true]);
  });

  it("repeats withRepeat, reversed every other run, and calls back once at the end", async () => {
    let x!: UIValue<number>;
    const runs: boolean[] = [];
    const finished: boolean[] = [];
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    const go = withTiming(100, { duration: 100, easing: Easing.linear }, (done) => void runs.push(done));
    ui.run(() => x.set(withRepeat(go, 3, true, (done) => void finished.push(done))));
    const values: number[] = [];
    ui.frame();
    for (let i = 0; i < 7; i++) {
      ui.frame(50);
      values.push(Math.round(lastApplied("opacity") as number));
    }
    // There, back, there again.
    expect(values).toEqual([50, 100, 50, 0, 50, 100, 100]);
    expect(runs).toEqual([true, true, true]);
    expect(finished).toEqual([true]);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("repeats without reverse from the start value, until cancelled when the count is 0", async () => {
    let x!: UIValue<number>;
    const finished: boolean[] = [];
    await mount(() => {
      x = createUIValue(20);
      return <View style={{ opacity: x }} />;
    });
    ui.run(() => x.set(withRepeat(withTiming(40, { duration: 100, easing: Easing.linear }), 0, false, (done) => void finished.push(done))));
    const values: number[] = [];
    ui.frame();
    for (let i = 0; i < 6; i++) {
      ui.frame(50);
      values.push(Math.round(lastApplied("opacity") as number));
    }
    expect(values).toEqual([30, 40, 30, 40, 30, 40]);
    ui.run(() => x.set(0));
    expect(finished).toEqual([false]);
  });

  it("slows withDecay down to a stop, and stops at a clamp bound", async () => {
    let x!: UIValue<number>;
    let y!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      y = createUIValue(0);
      return <View style={{ opacity: x, zIndex: y }} />;
    });
    ui.run(() => {
      x.set(withDecay({ velocity: 1000 }));
      y.set(withDecay({ velocity: 1000, clamp: [0, 100] }));
    });
    ui.frame();
    ui.frame(100);
    // 1 px/ms, keeping 0.998 per ms: 0.998 (1 - 0.998^100) / 0.002 ≈ 90.6.
    expect(lastApplied("opacity")).toBeCloseTo(90.6, 0);
    ui.frame(100);
    expect(lastApplied("zIndex")).toBe(100);
    ui.frames();
    // At most v0·d/(1−d) ≈ 499 away; it stops when under 1 unit/s.
    const end = lastApplied("opacity") as number;
    expect(end).toBeGreaterThan(495);
    expect(end).toBeLessThan(499);
    expect(ui.graph.size.animating).toBe(0);
  });

  it("hands withDecay the velocity of the animation it replaces", async () => {
    let x!: UIValue<number>;
    await mount(() => {
      x = createUIValue(0);
      return <View style={{ opacity: x }} />;
    });
    ui.run(() => x.set(withSpring(1000)));
    ui.frame();
    ui.frame();
    ui.frame();
    const before = lastApplied("opacity") as number;
    ui.run(() => x.set(withDecay()));
    ui.frame();
    ui.frame();
    expect(lastApplied("opacity") as number).toBeGreaterThan(before);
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
    allowDiagnostics("SN_UNKNOWN_STYLE_KEY");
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
