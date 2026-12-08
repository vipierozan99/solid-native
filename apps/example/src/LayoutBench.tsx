import { createSignal, For, onCleanup, Show } from "solid-js";
import { ScrollView, Text, View } from "@vipierozan99/solid-native-core";
import { LinearTransition } from "@vipierozan99/solid-native-animated";
import type { HostNode } from "@vipierozan99/solid-native-renderer";

/**
 * On-device checks for layout transitions (docs/transitions.md). Launch with
 * `--es screen layout --es scenario <s>`:
 *
 * - `boxes:<n>[:off]`: n boxes in a wrapping row whose size toggles every second, so every box
 *   moves, each with `layout={LinearTransition.duration(800)}`, or none with `off`. For
 *   scripts/layout-bench.mjs, against Reanimated's LinearTransition (react-bench/index.js).
 * - `moves`: native reparenting (packages/renderer/cpp/MountRewrites.h, `keepMovedViews`) with a layout transition.
 *   A card holding a scrolled ScrollView and three bars moves between columns A and B both ways,
 *   into a column C created for it and out of it as C is removed; once with its bars reordered
 *   in the same commit. The ScrollView's offset is native state: it survives only if the views
 *   are moved, not recreated. The card animates from where it was on screen into each column.
 *   Each column keeps a child of its own, so it isn't left empty: Fabric diffs a parent left
 *   empty first, and only a non-empty one makes the B -> A move arrive Insert first.
 *
 * Logs go to logcat as `[LayoutBench] ...`.
 */
const log = (message: string) => console.log(`[LayoutBench] ${message}`);

interface Stats {
  started: number;
  retargeted: number;
  frames: number;
  finished: number;
}
const solidUI = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidUI as
  | { layoutTransitionStats(): Stats }
  | undefined;

export function LayoutBench(props: { scenario?: string }) {
  const [kind, n, off] = (props.scenario ?? "boxes").split(":");
  if (kind === "moves") return <Moves />;
  return <Boxes n={Number(n ?? 200)} off={off === "off"} />;
}

function Boxes(props: { n: number; off: boolean }) {
  const [big, setBig] = createSignal(false);
  const ids = Array.from({ length: props.n }, (_, i) => i);
  const base = solidUI?.layoutTransitionStats();
  const timers = [
    setTimeout(() => log(`boxes n=${props.n} off=${props.off}`), 300),
    setTimeout(() => {
      const now = solidUI?.layoutTransitionStats();
      if (!now || !base) return;
      const delta = Object.fromEntries(Object.entries(now).map(([key, value]) => [key, value - ((base as any)[key] ?? 0)]));
      log(`stats=${JSON.stringify(delta)}`);
    }, 14_000),
  ];
  const toggle = setInterval(() => setBig(!big()), 1000);
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(toggle);
  });
  const layout = props.off ? undefined : LinearTransition.duration(800);
  return (
    <View style={{ flex: 1, paddingTop: 48, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "white" }}>
      <For each={ids}>
        {() => <View layout={layout} collapsable={false} style={{ width: big() ? 16 : 10, height: 10, margin: 2, backgroundColor: "#3182ce" }} />}
      </For>
    </View>
  );
}

function Moves() {
  // a→b, b→a (bars reordered), a→c (new parent), c→b (parent removed), b→c, c→a
  const steps = ["a", "b", "a", "c", "b", "c", "a"];
  const [pos, setPos] = createSignal("a");
  const [bars, setBars] = createSignal([0, 1, 2]);
  let scroller!: HostNode;
  const card = (
    <View layout={LinearTransition.duration(600)} style={{ width: 120, padding: 6, backgroundColor: "#2d3748" }}>
      <ScrollView ref={scroller} horizontal style={{ height: 40 }}>
        {Array.from({ length: 12 }, (_, i) => (
          <View style={{ width: 40, height: 40, backgroundColor: COLORS[i % COLORS.length], alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "white" }}>{i}</Text>
          </View>
        ))}
      </ScrollView>
      <For each={bars()}>{(n) => <View collapsable={false} style={{ height: 14, width: 30 + 30 * n, marginTop: 4, backgroundColor: COLORS[n] }} />}</For>
    </View>
  );
  // A wrapper Fabric flattens (no native view) on odd steps, and gives a view on even ones
  // (a background), moving with the card: its children are moved between native parents that
  // aren't their JS parents, and the wrapper itself is created or deleted as it moves.
  const [step, setStep] = createSignal(0);
  const wrapper = (
    <View style={{ marginTop: 6, padding: 4, flexDirection: "row", backgroundColor: step() % 2 ? undefined : "#feebc8" }}>
      <View collapsable={false} style={{ width: 20, height: 20, backgroundColor: "#e53e3e" }} />
      <View collapsable={false} style={{ width: 20, height: 20, marginLeft: 4, backgroundColor: "#3182ce" }} />
    </View>
  );
  const timers: ReturnType<typeof setTimeout>[] = [];
  const base = solidUI?.layoutTransitionStats();
  timers.push(
    setTimeout(() => {
      const now = solidUI?.layoutTransitionStats();
      if (!now || !base) return;
      const delta = Object.fromEntries(Object.entries(now).map(([key, value]) => [key, value - ((base as any)[key] ?? 0)]));
      log(`stats=${JSON.stringify(delta)}`);
    }, 2000 * steps.length + 1000),
  );
  timers.push(
    setTimeout(() => {
      scroller.dispatchCommand("scrollTo", [200, 0, false]);
      log("scrolled to 200");
    }, 800),
  );
  steps.slice(1).forEach((step, i) =>
    timers.push(
      setTimeout(() => {
        setPos(step);
        setStep(i + 1);
        if (i === 1) setBars([2, 0, 1]);
        log(`step ${i + 1} pos=${step} bars=${bars().join("")}`);
      }, 2000 + 2000 * i),
    ),
  );
  onCleanup(() => timers.forEach(clearTimeout));
  const column = { width: 140, height: 260, backgroundColor: "#e2e8f0" } as const;
  return (
    <View style={screen}>
      <Text>Moves: {pos()}</Text>
      <View style={{ flexDirection: "row", marginTop: 16, justifyContent: "space-between" }}>
        <View collapsable={false} style={column}>
          <View collapsable={false} style={{ height: 10, backgroundColor: "#a0aec0" }} />
          <Show when={pos() === "a"}>
            {card}
            {wrapper}
          </Show>
        </View>
        <View collapsable={false} style={{ ...column, marginTop: 80, justifyContent: "flex-end" }}>
          <Show when={pos() === "b"}>
            {card}
            {wrapper}
          </Show>
          <View collapsable={false} style={{ height: 10, backgroundColor: "#a0aec0" }} />
        </View>
      </View>
      <Show when={pos() === "c"}>
        <View collapsable={false} style={{ ...column, width: 300, height: 120, marginTop: 16, backgroundColor: "#c6f6d5" }}>
          {card}
          {wrapper}
        </View>
      </Show>
    </View>
  );
}

const COLORS = ["#d69e2e", "#805ad5", "#319795", "#dd6b20", "#3182ce", "#38a169"];
const screen = { flex: 1, paddingTop: 64, paddingHorizontal: 16, backgroundColor: "white" } as const;
