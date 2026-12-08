import { createSignal, Show } from "solid-js";
import { List, Text, View } from "@vipierozan99/solid-native-core";

/**
 * The list benchmark (docs/benchmark.md, "Lists against FlatList"): `n` rows of different
 * heights in a `List`. The same screen is written with FlatList in react-bench/index.js (same
 * items, same rows); scripts/list.mjs launches both, flings them and reads Android's frame
 * stats. The list mounts 1 s after the screen, once the app's startup is over; logs the time
 * from then to the first row's layout. Launch with
 * `--es screen listbench --es scenario <n>`.
 */
export function ListBench(props: { n?: string }) {
  const n = Number(props.n ?? 10000);
  const [shown, setShown] = createSignal(false);
  let t0 = 0;
  setTimeout(() => {
    t0 = performance.now();
    setShown(true);
  }, 1000);
  console.log(`[SolidBench] list n=${n}`);
  return (
    <View style={{ flex: 1, backgroundColor: "white" }}>
      <Show when={shown()}>
        <BenchList n={n} t0={() => t0} />
      </Show>
    </View>
  );
}

function BenchList(props: { n: number; t0: () => number }) {
  const items = listBenchItems(props.n);
  const t0 = props.t0();
  let logged = false;
  return (
    <List
      testID="list"
      style={{ flex: 1, backgroundColor: "white" }}
      each={items}
      key={(item) => item.id}
      estimatedItemHeight={64}
    >
      {(item, index) => (
        <View
          style={{
            flexDirection: "row",
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderColor: "#e2e8f0",
          }}
          onLayout={() => {
            if (logged || index() !== 0) return;
            logged = true;
            console.log(
              `[SolidBench] list mounted ms=${(performance.now() - t0).toFixed(1)}`,
            );
          }}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              marginRight: 12,
              backgroundColor: item().color,
            }}
          />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "600", color: "#111" }}>
              {item().title}
            </Text>
            <Text style={{ fontSize: 14, color: "#4a5568", marginTop: 2 }}>
              {item().body}
            </Text>
          </View>
        </View>
      )}
    </List>
  );
}

export interface ListBenchItem {
  id: number;
  title: string;
  body: string;
  color: string;
}

const COLORS = [
  "#3182ce",
  "#38a169",
  "#d69e2e",
  "#e53e3e",
  "#805ad5",
  "#dd6b20",
];
const WORDS =
  "the list renders only the rows near the screen and reuses their views for the next ones in".split(
    " ",
  );

/** The rows: 1 to 3 lines of body text. Same as listItems in react-bench/index.js. */
export function listBenchItems(n: number): ListBenchItem[] {
  return Array.from({ length: n }, (_, id) => {
    const words = 3 + ((id * 13) % 26);
    return {
      id,
      title: `Row ${id}`,
      body: Array.from(
        { length: words },
        (_, w) => WORDS[(id + w) % WORDS.length],
      ).join(" "),
      color: COLORS[id % COLORS.length]!,
    };
  });
}
