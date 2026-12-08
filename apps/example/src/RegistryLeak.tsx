import { createSignal, For, onCleanup, Show } from "solid-js";
import { observeCommits } from "@vipierozan99/solid-native-renderer";
import { Text, View } from "@vipierozan99/solid-native-core";
import { createUIValue } from "@vipierozan99/solid-native-animated";

/**
 * Registry growth check (docs/animated.md, "Costs and limits"): mounts 100 boxes whose opacity
 * is a UI value, removes them, and repeats. Each round ends with a probe commit that only
 * changes a label, and logs how long the commit took (its `completeRoot` runs RN's commit
 * hooks, including the AnimationBackend's, which visits every node family in its registry).
 * Mode `plain` uses static opacity, as the control; `<mode>:<n>` mounts n boxes a round. Launch with `--es screen leak --es scenario
 * ui|plain`; lines are `[Leak] round=… probe=…ms`.
 */
const ROUNDS = 40;
const PROBES = 5;

export function RegistryLeak(props: { mode?: string }) {
  const [kind, count] = (props.mode ?? "ui").split(":");
  const ui = kind !== "plain";
  const BOXES = Number(count) || 100;
  const opacity = createUIValue(0.5);
  const [shown, setShown] = createSignal(false);
  const [label, setLabel] = createSignal(0);
  let last = 0;
  const stopObserving = observeCommits((stats) => {
    last = stats.end - stats.built;
  });
  // Opened from the playground's menu, it can be closed mid-run: stop there.
  let closed = false;
  onCleanup(() => {
    closed = true;
    stopObserving();
  });
  const boxes = Array.from({ length: BOXES }, (_, i) => i);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 30));

  (async () => {
    await wait();
    for (let round = 0; round <= ROUNDS; round++) {
      if (closed) return;
      let probe = 0;
      for (let i = 0; i < PROBES; i++) {
        setLabel((n) => n + 1);
        await wait();
        probe += last;
      }
      console.log(`[Leak] round=${round} probe=${(probe / PROBES).toFixed(3)}ms`);
      if (round % 10 === 0) console.log(`[Leak] heap round=${round}`);
      setShown(true);
      await wait();
      setShown(false);
      await wait();
    }
    console.log("[Leak] done");
  })();

  return (
    <View style={{ flex: 1, paddingTop: 48 }}>
      <Text>Probe {label()}</Text>
      <Show when={shown()}>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <For each={boxes}>
            {() => <View style={{ width: 20, height: 20, margin: 1, backgroundColor: "teal", opacity: ui ? opacity : 0.5 }} />}
          </For>
        </View>
      </Show>
    </View>
  );
}
