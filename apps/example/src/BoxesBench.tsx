import { For } from "solid-js";
import { View } from "@vipierozan99/solid-native-core";
import { createUIMemo, createUIValue, Easing, withRepeat, withTiming } from "@vipierozan99/solid-native-animated";

/**
 * The animation benchmark (docs/benchmark.md, "Animations against Reanimated"): `n` boxes, each
 * with its own looping animation on the UI thread, moving and turning it. The same screen is
 * written with Reanimated in react-bench/index.js; scripts/boxes.mjs launches both and reads
 * Android's frame stats. Launch with `--es screen boxes --es scenario <n>`.
 */
export function BoxesBench(props: { n?: string }) {
  const n = Number(props.n ?? 100);
  const boxes = Array.from({ length: n }, (_, i) => {
    const v = createUIValue(0);
    v.set(withRepeat(withTiming(1, { duration: 800 + (i % 9) * 50, easing: Easing.linear }), 0, true));
    // One worklet per box for its whole transform, as useAnimatedStyle is in the React version.
    return createUIMemo(() => [{ translateX: v() * 20 }, { rotate: `${v() * 180}deg` }]);
  });
  console.log(`[SolidBench] boxes n=${n}`);
  return (
    <View style={{ flex: 1, paddingTop: 48, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "white" }}>
      <For each={boxes}>{(transform) => <View style={{ width: 10, height: 10, margin: 2, backgroundColor: "#3182ce", transform }} />}</For>
    </View>
  );
}
