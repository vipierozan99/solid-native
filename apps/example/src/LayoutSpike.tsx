import { createSignal, For, onCleanup, Show } from "solid-js";
import { scheduleOnRN } from "react-native-worklets";
import { ScrollView, Text, View } from "@solid-native/core";
import { createUIMemo, createUIValue, withRepeat, withTiming } from "@solid-native/animated";
import type { ExitContext, HostNode } from "@solid-native/renderer";

/**
 * Layout-transition spike (docs/layout-animations-research.md, open question 1), driving
 * SolidLayoutSpike.cpp. Launch with `--es screen layout --es scenario <s>`:
 *
 * - `log`: logs the mutation stream the spike's delegate receives (logcat tag SolidLayoutSpike)
 *   for a box whose width toggles, three keyed rows that reverse, and a box whose opacity is a UI
 *   value (AnimationBackend commits). Nothing is animated.
 * - `anim`: the same screen, with the box and the rows watched (1 s transitions). JS recolors the
 *   box every 250 ms and its opacity is a UI value, so JS commits and backend commits both land
 *   during the transitions.
 * - `boxes:<n>[:off]`: n boxes in a wrapping row whose size toggles every second, so every box
 *   moves; all watched (800 ms), or none with `off`. For scripts/layout-spike.mjs.
 * - `retarget`: a box with 1 s transitions whose layout toggles every 400 ms, so each transition
 *   is retargeted mid-flight. Its frames are traced.
 * - `nested`: a watched box inside a watched box; both change layout in the same commit.
 * - `reparent`: a watched box moving between two native parents.
 * - `moves`: native reparenting (packages/renderer/cpp/Reparenting.cpp). A card holding a scrolled
 *   ScrollView and three bars moves between columns A and B both ways, into a column C created
 *   for it and out of it as C is removed; once with its bars reordered in the same commit. The
 *   ScrollView's offset is native state: it survives only if the views are moved, not recreated.
 *   Each column keeps a child of its own, so it isn't left empty: Fabric diffs a parent left
 *   empty first, and only a non-empty one makes the B → A move arrive Insert first.
 * - `presence`: a list whose rows enter (UI values), exit (the renderer's experimental `exiting`
 *   ghost) and slide (the spike's layout transitions) as rows are removed and added.
 */
interface Spike {
  install(): number;
  watch(shadow: unknown, ms: number): number;
  trace(shadow: unknown): number;
  unwatchAll(): void;
  setLog(on: boolean): void;
  stats(): Record<string, unknown>;
  reset(): void;
}

const spike = (globalThis as { nativeModuleProxy?: Record<string, any> }).nativeModuleProxy?.SolidLayoutSpike as Spike;
const log = (message: string) => console.log(`[LayoutSpike] ${message}`);

export function LayoutSpike(props: { scenario?: string }) {
  const [kind, n, off] = (props.scenario ?? "anim").split(":");
  if (kind === "boxes") return <Boxes n={Number(n ?? 200)} off={off === "off"} />;
  if (kind === "retarget") return <Retarget />;
  if (kind === "nested") return <Nested />;
  if (kind === "reparent") return <Reparent />;
  if (kind === "presence") return <Presence />;
  if (kind === "moves") return <Moves />;
  return <Mixed watch={kind === "anim" || kind === "animlog"} log={kind !== "anim"} />;
}

function Mixed(props: { watch: boolean; log: boolean }) {
  const [wide, setWide] = createSignal(false);
  const [blue, setBlue] = createSignal(false);
  const [rows, setRows] = createSignal(["A", "B", "C"]);
  const pulse = createUIValue(1);
  pulse.set(withRepeat(withTiming(0.4, { duration: 700 }), 0, true));
  let box!: HostNode;
  const rowNodes: HostNode[] = [];

  const timers: ReturnType<typeof setTimeout>[] = [];
  timers.push(
    setTimeout(() => {
      spike.install();
      if (props.watch) {
        const tags = [box, ...rowNodes].map((node) => spike.watch(node.shadow, 1000));
        log(`watching ${tags.join(",")}`);
      }
      if (props.log) spike.setLog(true);
      log(`installed watch=${props.watch}`);
    }, 500),
  );
  const toggle = setInterval(() => {
    setWide(!wide());
    setRows([...rows()].reverse());
    log(`toggle wide=${wide()} rows=${rows().join("")}`);
  }, props.watch ? 2000 : 1500);
  const recolor = props.watch ? setInterval(() => setBlue(!blue()), 250) : undefined;
  timers.push(
    setTimeout(() => {
      clearInterval(toggle);
      clearInterval(recolor);
      log(`done stats=${JSON.stringify(spike.stats())}`);
    }, props.watch ? 12_500 : 5_000),
    setTimeout(() => spike.setLog(false), 4_000),
  );
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(toggle);
    clearInterval(recolor);
    spike.unwatchAll();
  });

  return (
    <View style={{ flex: 1, paddingTop: 64, paddingHorizontal: 16, backgroundColor: "white" }}>
      <Text>Layout spike</Text>
      <View
        ref={box}
        style={{
          marginTop: 16,
          height: 80,
          width: wide() ? 300 : 80,
          marginLeft: wide() ? 60 : 0,
          backgroundColor: blue() ? "#2b6cb0" : "#c53030",
        }}
      />
      <View style={{ marginTop: 16, width: 80, height: 40, backgroundColor: "#38a169", opacity: pulse }} />
      <View style={{ marginTop: 16 }}>
        <For each={rows()}>
          {(row) => (
            <View
              ref={(node: HostNode) => rowNodes.push(node)}
              // A watched view must hold its children natively: Fabric hoists the children of a
              // view that doesn't form a stacking context, and they wouldn't move with it.
              collapsable={false}
              style={{ height: 48, marginVertical: 4, backgroundColor: row === "A" ? "#d69e2e" : row === "B" ? "#805ad5" : "#319795" }}
            >
              <Text style={{ color: "white", padding: 12 }}>{row}</Text>
            </View>
          )}
        </For>
      </View>
    </View>
  );
}

function Boxes(props: { n: number; off: boolean }) {
  const [big, setBig] = createSignal(false);
  const nodes: HostNode[] = [];
  const ids = Array.from({ length: props.n }, (_, i) => i);
  const timers = [
    setTimeout(() => {
      spike.install();
      if (!props.off) for (const node of nodes) spike.watch(node.shadow, 800);
      spike.reset();
      log(`boxes n=${props.n} off=${props.off}`);
    }, 300),
    setTimeout(() => log(`stats=${JSON.stringify(spike.stats())}`), 14_000),
  ];
  const toggle = setInterval(() => setBig(!big()), 1000);
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(toggle);
    spike.unwatchAll();
  });
  return (
    <View style={{ flex: 1, paddingTop: 48, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "white" }}>
      <For each={ids}>
        {() => (
          <View
            ref={(node: HostNode) => nodes.push(node)}
            style={{ width: big() ? 16 : 10, height: 10, margin: 2, backgroundColor: "#3182ce" }}
          />
        )}
      </For>
    </View>
  );
}

/** Installs the spike after the first commit, watches `nodes()` (and traces `traced()`), and toggles every `period` ms. */
function useSpike(options: { nodes: () => HostNode[]; traced?: () => HostNode[]; ms: number; period: number; until: number; toggle: () => void; log?: boolean }) {
  const timers = [
    setTimeout(() => {
      spike.install();
      for (const node of options.nodes()) spike.watch(node.shadow, options.ms);
      for (const node of options.traced?.() ?? []) spike.trace(node.shadow);
      if (options.log) spike.setLog(true);
      log(`installed tags=${options.nodes().map((node) => node.tag).join(",")}`);
    }, 500),
  ];
  let count = 0;
  const interval = setInterval(() => {
    options.toggle();
    log(`toggle ${++count}`);
  }, options.period);
  timers.push(
    setTimeout(() => {
      clearInterval(interval);
      spike.setLog(false);
      log(`done stats=${JSON.stringify(spike.stats())}`);
    }, options.until),
  );
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(interval);
    spike.unwatchAll();
  });
}

const screen = { flex: 1, paddingTop: 64, paddingHorizontal: 16, backgroundColor: "white" } as const;

function Retarget() {
  const [right, setRight] = createSignal(false);
  let box!: HostNode;
  useSpike({ nodes: () => [box], traced: () => [box], ms: 1000, period: 400, until: 4800, toggle: () => setRight(!right()) });
  return (
    <View style={screen}>
      <Text>Retarget</Text>
      <View ref={box} style={{ marginTop: 16, height: 80, width: right() ? 200 : 80, marginLeft: right() ? 180 : 0, backgroundColor: "#c53030" }} />
    </View>
  );
}

function Nested() {
  const [b, setB] = createSignal(false);
  let outer!: HostNode;
  let inner!: HostNode;
  useSpike({ nodes: () => [outer, inner], traced: () => [outer, inner], ms: 1000, period: 1500, until: 7000, toggle: () => setB(!b()) });
  return (
    <View style={screen}>
      <Text>Nested</Text>
      <View
        ref={outer}
        collapsable={false}
        style={{ marginTop: 16, height: 200, width: b() ? 300 : 160, marginLeft: b() ? 60 : 0, backgroundColor: "#2b6cb0", padding: 10 }}
      >
        <View
          ref={inner}
          collapsable={false}
          style={{ width: 60, height: 60, alignSelf: b() ? "flex-end" : "flex-start", marginTop: b() ? 110 : 0, backgroundColor: "#ecc94b" }}
        />
        <View style={{ width: 40, height: 20, alignSelf: "center", backgroundColor: "#e53e3e" }} />
      </View>
    </View>
  );
}

function Reparent() {
  const [left, setLeft] = createSignal(true);
  let item!: HostNode;
  const box = <View ref={item} collapsable={false} style={{ width: 60, height: 60, margin: 10, backgroundColor: "#d69e2e" }} />;
  useSpike({ nodes: () => [item], traced: () => [item], ms: 1000, period: 1500, until: 7000, toggle: () => setLeft(!left()), log: true });
  const column = { width: 140, height: 300, backgroundColor: "#e2e8f0" } as const;
  return (
    <View style={screen}>
      <Text>Reparent</Text>
      <View style={{ flexDirection: "row", marginTop: 16, justifyContent: "space-between" }}>
        <View collapsable={false} style={column}>
          <Show when={left()}>{box}</Show>
        </View>
        <View collapsable={false} style={{ ...column, marginTop: 120, justifyContent: "flex-end" }}>
          <Show when={!left()}>{box}</Show>
        </View>
      </View>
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
    <View collapsable={false} style={{ width: 120, padding: 6, backgroundColor: "#2d3748" }}>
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

function Presence() {
  let next = 4;
  const [items, setItems] = createSignal([0, 1, 2, 3]);
  const nodes = new Map<number, HostNode>();
  const timers: ReturnType<typeof setTimeout>[] = [];
  let installed = false;
  timers.push(
    setTimeout(() => {
      spike.install();
      installed = true;
      for (const node of nodes.values()) spike.watch(node.shadow, 400);
      spike.trace(nodes.get(3)!.shadow);
      log("installed");
    }, 500),
  );
  let step = 0;
  const interval = setInterval(() => {
    step++;
    // Odd steps remove the second row; even steps add one at the top.
    if (step % 2) setItems(items().filter((_, i) => i !== 1));
    else setItems([next++, ...items()]);
    log(`step ${step} items=${items().join(",")}`);
  }, 1200);
  timers.push(setTimeout(() => clearInterval(interval), 8000), setTimeout(() => log(`done stats=${JSON.stringify(spike.stats())}`), 9000));
  onCleanup(() => {
    timers.forEach(clearTimeout);
    clearInterval(interval);
    spike.unwatchAll();
  });

  const exit = ({ setStyle, done }: ExitContext) => {
    const v = createUIValue(1);
    setStyle({ opacity: v, transform: [{ scale: createUIMemo(() => 0.6 + 0.4 * v()) }] });
    v.set(
      withTiming(0, { duration: 400 }, (finished) => {
        "worklet";
        if (finished) scheduleOnRN(done);
      }),
    );
  };

  return (
    <View style={screen}>
      <Text>Presence</Text>
      <View style={{ marginTop: 16 }}>
        <For each={items()}>
          {(item) => {
            const enter = createUIValue(0);
            enter.set(withTiming(1, { duration: 400 }));
            const translateX = createUIMemo(() => (1 - enter()) * -60);
            return (
              <View
                ref={(node: HostNode) => {
                  nodes.set(item, node);
                  // Rows added after install: watch them after their first commit.
                  if (installed) setTimeout(() => spike.watch(node.shadow, 400), 50);
                }}
                collapsable={false}
                exiting={exit}
                style={{ height: 56, marginVertical: 4, backgroundColor: COLORS[item % COLORS.length], opacity: enter, transform: [{ translateX }] }}
              >
                <Text style={{ color: "white", padding: 16 }}>Row {item}</Text>
              </View>
            );
          }}
        </For>
      </View>
    </View>
  );
}
