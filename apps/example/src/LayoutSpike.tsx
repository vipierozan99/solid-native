import { createSignal, For, onCleanup } from "solid-js";
import { Text, View } from "@solid-native/core";
import { createUIValue, withRepeat, withTiming } from "@solid-native/animated";
import type { HostNode } from "@solid-native/renderer";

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
 */
interface Spike {
  install(): number;
  watch(shadow: unknown, ms: number): number;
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
