// React version of the benchmark screen (src/Bench.tsx), for comparing renderers on the same
// native app and instrumentation, and of the animation benchmark (src/BoxesBench.tsx), with
// Reanimated. Built only with `-PreactBench` (android/app/build.gradle),
// which installs it as com.solidexample.react; see docs/benchmark.md.
//
// Plain createElement instead of JSX: the app's Babel config leaves JSX to Solid's plugin.
// Scenarios match Bench.tsx one for one, written the way React code normally is: rows are
// memoized and keyed by id, and an update replaces only the objects that changed.
import { createElement as h, memo, useEffect, useState } from "react";
import { AppRegistry, FlatList, Text, View } from "react-native";
import Animated, { Easing, LinearTransition, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

const WARMUP = 5;
const RUNS = 30;
const DEFAULT_GAP = 150;
const ROWS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const f = (ms) => ms.toFixed(3);

let nextId = 1;
const makeRows = (count) => Array.from({ length: count }, () => ({ id: nextId++, label: `Row ${nextId - 1}` }));

const Row = memo(function Row({ row }) {
  return h(
    View,
    { style: { flexDirection: "row", paddingVertical: 1 } },
    h(Text, { style: { width: 60, fontSize: 9 } }, row.id),
    h(Text, { style: { fontSize: 9 } }, row.label),
  );
});

function RowList({ rows }) {
  return h(View, null, rows.map((row) => h(Row, { key: row.id, row })));
}

function Deep({ depth, color }) {
  return depth === 0
    ? h(View, { style: { width: 20, height: 20, backgroundColor: color } })
    : h(View, { style: { padding: 0 } }, h(Deep, { depth: depth - 1, color }));
}

/** A scenario's state lives in its view; `step` reaches it through the setter the view registers. */
function stateful(initial, render) {
  let set;
  function Scenario() {
    const [state, setState] = useState(initial);
    set = setState;
    return render(state);
  }
  return { view: () => h(Scenario), set: (update) => set(update) };
}

function listScenario(name, initial, step, gap) {
  return {
    name,
    gap,
    setup() {
      const s = stateful(makeRows(initial), (rows) => h(RowList, { rows }));
      return { view: s.view, step: (i) => s.set((rows) => step(rows, i) ?? rows) };
    },
  };
}

const SCENARIOS = [
  {
    name: "counter",
    setup() {
      const s = stateful(0, (count) => h(View, null, h(Text, null, "Count: ", count)));
      return { view: s.view, step: (i) => s.set(i + 1) };
    },
  },
  {
    name: "deep-50-prop",
    setup() {
      const s = stateful("red", (color) => h(Deep, { depth: 50, color }));
      return { view: s.view, step: (i) => s.set(i % 2 ? "red" : "blue") };
    },
  },
  {
    name: "list-create-clear",
    gap: 600,
    setup() {
      const s = stateful([], (rows) => h(RowList, { rows }));
      return {
        view: s.view,
        step(i) {
          const create = i % 2 === 0;
          s.set(create ? makeRows(ROWS) : []);
          return create ? "list-create-1k" : "list-clear-1k";
        },
      };
    },
  },
  listScenario("list-append-1k", ROWS, (rows) => [...rows, ...makeRows(1)]),
  listScenario("list-remove-first-1k", ROWS + WARMUP + RUNS, (rows) => rows.slice(1)),
  listScenario("list-swap-1k", ROWS, (rows) => {
    const next = [...rows];
    [next[1], next[ROWS - 2]] = [next[ROWS - 2], next[1]];
    return next;
  }),
  listScenario("list-reverse-1k", ROWS, (rows) => [...rows].reverse(), 300),
  listScenario("list-update-every-10th-1k", ROWS, (rows, i) =>
    rows.map((row, r) => (r % 10 === 0 ? { id: row.id, label: `Row ${row.id} (${i})` } : row)),
  ),
];

async function run(only, setCurrent, setStatus) {
  const samples = [];
  await sleep(500);
  for (const scenario of SCENARIOS) {
    if (only && scenario.name !== only) continue;
    setStatus(scenario.name);
    const { view, step } = scenario.setup();
    setCurrent(() => view);
    const gap = scenario.gap ?? DEFAULT_GAP;
    await sleep(gap * 2);
    let previous;
    for (let i = 0; i < WARMUP + RUNS; i++) {
      await sleep(gap);
      const t0 = performance.now();
      if (previous) previous.until = t0;
      const name = step(i) ?? scenario.name;
      previous = { scenario: name, t0, until: Infinity };
      if (i >= WARMUP) samples.push(previous);
    }
    await sleep(gap);
    if (previous) previous.until = performance.now();
    setCurrent(() => null);
    await sleep(gap * 2);
  }
  setStatus("Done");
  // React has no commit hook here; scripts/bench.mjs times these from the native lines.
  for (const { scenario, t0, until } of samples) {
    console.log(`[SolidBench] sample ${scenario} t0=${f(t0)} until=${f(until)} commits=0`);
  }
  console.log("[SolidBench] done");
}

function Bench({ only }) {
  const [current, setCurrent] = useState(null);
  const [status, setStatus] = useState("Starting…");
  useEffect(() => void run(only, setCurrent, setStatus), []);
  return h(
    View,
    { style: { flex: 1, paddingTop: 48, paddingHorizontal: 8, backgroundColor: "white" } },
    h(Text, { style: { fontSize: 14, color: "#666", marginBottom: 4 } }, status),
    current ? current() : null,
  );
}

/** One box of the animation benchmark (src/BoxesBench.tsx): its own looping animation, moving and turning it. */
const BOX = { width: 10, height: 10, margin: 2, backgroundColor: "#3182ce" };
function Box({ i }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withRepeat(withTiming(1, { duration: 800 + (i % 9) * 50, easing: Easing.linear }), -1, true);
  }, []);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: v.value * 20 }, { rotate: `${v.value * 180}deg` }] }));
  return h(Animated.View, { style: [BOX, style] });
}

function Boxes({ n }) {
  useEffect(() => console.log(`[SolidBench] boxes n=${n}`), []);
  return h(
    View,
    { style: { flex: 1, paddingTop: 48, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "white" } },
    Array.from({ length: n }, (_, i) => h(Box, { key: i, i })),
  );
}

/**
 * The layout-transition spike's boxes (src/LayoutSpike.tsx, `boxes:<n>[:off]`) with Reanimated's
 * layout animations: n boxes whose size toggles every second, each with an 800 ms LinearTransition
 * (or none with `off`), eased in and out as the spike's C++ does.
 */
const LAYOUT = LinearTransition.duration(800).easing(Easing.inOut(Easing.cubic));
function LayoutBoxes({ n, off }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    console.log(`[LayoutSpike] boxes n=${n} off=${off}`);
    const id = setInterval(() => setBig((b) => !b), 1000);
    return () => clearInterval(id);
  }, []);
  const style = { ...BOX, width: big ? 16 : 10 };
  return h(
    View,
    { style: { flex: 1, paddingTop: 48, flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", backgroundColor: "white" } },
    Array.from({ length: n }, (_, i) => h(Animated.View, { key: i, style, layout: off ? undefined : LAYOUT })),
  );
}

/** The rows of the list benchmark: same items as listBenchItems in src/ListBench.tsx. */
const LIST_COLORS = ["#3182ce", "#38a169", "#d69e2e", "#e53e3e", "#805ad5", "#dd6b20"];
const LIST_WORDS = "the list renders only the rows near the screen and reuses their views for the next ones in".split(" ");
const listItems = (n) =>
  Array.from({ length: n }, (_, id) => {
    const words = 3 + ((id * 13) % 26);
    return {
      id,
      title: `Row ${id}`,
      body: Array.from({ length: words }, (_, w) => LIST_WORDS[(id + w) % LIST_WORDS.length]).join(" "),
      color: LIST_COLORS[id % LIST_COLORS.length],
    };
  });

let listT0 = 0;
let listLogged = false;
const ListRow = memo(function ListRow({ item, first }) {
  return h(
    View,
    {
      style: { flexDirection: "row", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: "#e2e8f0" },
      onLayout: first
        ? () => {
            if (listLogged) return;
            listLogged = true;
            console.log(`[SolidBench] list mounted ms=${(performance.now() - listT0).toFixed(1)}`);
          }
        : undefined,
    },
    h(View, { style: { width: 36, height: 36, borderRadius: 18, marginRight: 12, backgroundColor: item.color } }),
    h(
      View,
      { style: { flex: 1 } },
      h(Text, { style: { fontSize: 16, fontWeight: "600", color: "#111" } }, item.title),
      h(Text, { style: { fontSize: 14, color: "#4a5568", marginTop: 2 } }, item.body),
    ),
  );
});
const renderListRow = ({ item, index }) => h(ListRow, { item, first: index === 0 });
const listKey = (item) => String(item.id);

/** The list benchmark (src/ListBench.tsx) with FlatList, at its defaults: rows of unknown height, measured. Mounted 1 s after the screen, as there. */
function ListScreen({ n }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    console.log(`[SolidBench] list n=${n}`);
    const timer = setTimeout(() => {
      listT0 = performance.now();
      setShown(true);
    }, 1000);
    return () => clearTimeout(timer);
  }, []);
  return h(View, { style: { flex: 1, backgroundColor: "white" } }, shown ? h(BenchList, { n }) : null);
}

function BenchList({ n }) {
  const [items] = useState(() => listItems(n));
  return h(FlatList, { style: { flex: 1 }, data: items, renderItem: renderListRow, keyExtractor: listKey });
}

/** Same launch props as src/Root.tsx. Without `screen: "bench"`, `"boxes"` or `"listbench"`, a placeholder: startup isn't compared (the Solid app starts on its demo screen). */
function Root({ screen, scenario, logCommits }) {
  if (logCommits) console.log(`[SolidBench] bundleStart=${globalThis.__BUNDLE_START_TIME__?.toFixed(3)}`);
  if (screen === "boxes") return h(Boxes, { n: Number(scenario ?? 100) });
  if (screen === "layout") {
    const [, n, off] = (scenario ?? "boxes:200").split(":");
    return h(LayoutBoxes, { n: Number(n ?? 200), off: off === "off" });
  }
  if (screen === "listbench") return h(ListScreen, { n: Number(scenario ?? 10000) });
  return screen === "bench" ? h(Bench, { only: scenario }) : h(Text, null, "React bench");
}

AppRegistry.registerComponent("SolidExample", () => Root);
