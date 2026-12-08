import { createSignal, For, onCleanup, onSettled } from "solid-js";
import { observeCommits } from "@vipierozan99/solid-native-renderer";
import { Text, View } from "@vipierozan99/solid-native-core";
import { Stack } from "@vipierozan99/solid-native-navigation";

/**
 * What hidden screens cost (docs/navigation.md, "Hidden screens"): a stack with `hidden` screens
 * under the top one, each screen 100 texts reading one signal, changed on each frame for 240
 * frames. Logs the time from the change to the end of the native commit, and the nodes cloned.
 * Launch with `--es screen freeze --es scenario <hidden>`, or `<hidden>-freeze` with `freezeOnBlur`;
 * reads `[FreezeBench]` from logcat.
 */
const [tick, setTick] = createSignal(0);
const TEXTS = Array.from({ length: 100 }, (_, i) => i);

function Page(props: { params: { n: number } }) {
  return (
    <View testID={`freeze-page-${props.params.n}`} style={{ flex: 1, backgroundColor: "white", paddingTop: 48, flexDirection: "row", flexWrap: "wrap" }}>
      <Text testID={`freeze-tick-${props.params.n}`} style={{ width: "100%" }}>{`tick ${tick()}`}</Text>
      <For each={TEXTS}>{(i) => <Text style={{ width: 36, fontSize: 10 }}>{`${i}:${tick() % 100}`}</Text>}</For>
    </View>
  );
}

export function FreezeBench(props: { hidden?: string }) {
  const [count, mode] = (props.hidden ?? "0").split("-");
  const hidden = Number(count);
  const freeze = mode === "freeze";
  const routes = Array.from({ length: hidden + 1 }, (_, n) => ({ name: "page" as const, params: { n } }));
  const samples: { total: number; commit: number; cloned: number }[] = [];
  let started = 0;
  let frame = 0;
  let handle = 0;
  const stop = observeCommits((stats) => {
    if (started) samples.push({ total: stats.end - started, commit: stats.end - stats.built, cloned: stats.cloned });
    started = 0;
  });
  const step = () => {
    if (frame++ >= 240) return report();
    started = performance.now();
    setTick((t) => t + 1);
    handle = requestAnimationFrame(step);
  };
  const report = () => {
    // The first 40 frames warm up.
    const kept = samples.slice(40);
    const avg = (key: "total" | "commit" | "cloned") => kept.reduce((sum, s) => sum + s[key], 0) / kept.length;
    const sorted = kept.map((s) => s.total).sort((a, b) => a - b);
    console.log(
      `[FreezeBench] hidden=${hidden}${freeze ? " freeze" : ""} frames=${kept.length} totalMs=${avg("total").toFixed(2)} p90Ms=${sorted[Math.floor(sorted.length * 0.9)]!.toFixed(2)} commitMs=${avg("commit").toFixed(2)} cloned=${avg("cloned").toFixed(0)}`,
    );
  };
  onSettled(() => {
    const timer = setTimeout(() => (handle = requestAnimationFrame(step)), 1500);
    return () => clearTimeout(timer);
  });
  onCleanup(() => {
    cancelAnimationFrame(handle);
    stop();
  });
  return <Stack<{ page: { n: number } }> initial={routes} screens={{ page: { component: Page, options: { headerShown: false, freezeOnBlur: freeze } } }} />;
}
