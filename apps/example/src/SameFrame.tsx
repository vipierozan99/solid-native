import { createSignal, onCleanup } from "solid-js";
import { observeCommits, type HostNode } from "@vipierozan99/solid-native-renderer";
import { Text, View } from "@vipierozan99/solid-native-core";
import { toUI } from "@vipierozan99/solid-native-animated";

/**
 * Same-frame check (architecture §9.1, docs/animated.md "Same frame"). Each step, one
 * JS task changes box A's opacity through an ordinary commit and box B's translateX through
 * the path under test; both encode the step. FrameSampler.kt reads both before every drawn
 * frame and logs a MISMATCH when they disagree, which is the one-frame inconsistency §9.1 is
 * about.
 *
 * Scenarios (`--es scenario <when>[:<kind>]`):
 * - `commit`: control. B's translateX is an ordinary prop in the same commit.
 * - `in-task`: B's value goes through RN's AnimationBackend (SolidUISpike.pushFromJS) during
 *   the task, before the renderer's commit at the end of it.
 * - `after-commit`: the same push, but from the renderer's rendering update, right after its
 *   commit (here through `observeCommits`).
 * - `toUI`: B's translateX, or its width with kind `width`, is a `toUI` value of the step,
 *   through @vipierozan99/solid-native-animated: what apps use.
 * Kinds, for the pushes: `typed` (default) and `raw` translateX, or `width` (see
 * SolidUISpike.cpp). A third part, `busy` or `busy<ms>`, keeps the task running 8 (or <ms>) ms after
 * its changes, so anything mounted during the task gets a head start on the commit.
 */
const STEPS = 400;

export function SameFrame(props: { mode?: string }) {
  const [mode = "commit", kind = "typed", busy] = (props.mode ?? "").split(":").map((part) => part || undefined);
  const spike = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidUISpike;
  const [step, setStep] = createSignal(0);
  let boxB!: HostNode;
  let pending: number | undefined;
  const log = (message: string) => console.log(`[SameFrame] ${message} t=${performance.now().toFixed(1)}`);

  const stopObserving =
    mode === "after-commit"
      ? observeCommits(() => {
          if (pending === undefined) return;
          spike.pushFromJS(boxB.shadow, pending * 10, kind);
          pending = undefined;
        })
      : () => {};

  let n = 0;
  let timer: ReturnType<typeof setTimeout>;
  const tick = () => {
    n++;
    const k = n % 20;
    setStep(k);
    if (mode === "in-task") spike.pushFromJS(boxB.shadow, k * 10, kind);
    if (mode === "after-commit") pending = k;
    if (busy) {
      const end = performance.now() + (Number(busy.slice(4)) || 8);
      while (performance.now() < end) {
        // The rest of the task.
      }
    }
    if (n < STEPS) {
      // 20–60 ms apart, so steps fall at every point of the frame.
      timer = setTimeout(tick, 20 + ((n * 37) % 41));
    } else {
      log(`done mode=${mode}:${kind}${busy ? `:${busy}` : ""} steps=${n}`);
    }
  };
  const start = setTimeout(() => {
    log(`start mode=${mode}:${kind}`);
    tick();
  }, 1000);
  onCleanup(() => {
    clearTimeout(start);
    clearTimeout(timer);
    stopObserving();
  });

  const widthUI = mode === "toUI" && kind === "width" ? toUI(() => 80 + step() * 10) : undefined;
  const xUI = mode === "toUI" && kind !== "width" ? toUI(() => step() * 10) : undefined;
  const styleB = () =>
    mode === "commit"
      ? { transform: [{ translateX: step() * 10 }] }
      : widthUI
        ? { width: widthUI }
        : xUI
          ? { transform: [{ translateX: xUI }] }
          : {};

  return (
    <View style={{ flex: 1, paddingTop: 200, backgroundColor: "white" }}>
      <Text style={{ fontSize: 14, color: "#666", paddingLeft: 8 }}>
        Same frame: {mode} {kind}
      </Text>
      <View testID="frameA" style={{ width: 80, height: 80, margin: 8, backgroundColor: "#ff0000", opacity: 0.05 + 0.04 * step() }} />
      <View
        testID="frameB"
        ref={(node: HostNode) => (boxB = node)}
        style={{ width: 80, height: 80, margin: 8, backgroundColor: "#0000ff", ...styleB() }}
      />
    </View>
  );
}
