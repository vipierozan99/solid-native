import { createSignal, For, onCleanup, untrack, type Accessor } from "solid-js";
import { Pressable, StyleSheet, Text, View } from "@vipierozan99/solid-native-core";
import { observeCommits, type CommitStats, type JSX } from "@vipierozan99/solid-native-renderer";

/**
 * The benchmark screen (docs/benchmark.md). Launched by `apps/example/scripts/bench.mjs` with
 * `--es screen bench`; runs every scenario once and logs its samples to logcat.
 *
 * Each step is one batch of signal writes in its own timer task, followed by a gap long enough
 * for the mount to finish, so a step's commit and mount don't overlap the next step's. Only the
 * write-to-commit path is timed here; the host script adds native mount times from MountLogger.
 *
 * Scenarios go through components and signals only, never the binding, so the same screen
 * measures M2's C++ binding as long as it reports commits through `observeCommits`.
 */
export function Bench(props: { only?: string }) {
  const [current, setCurrent] = createSignal<(() => JSX.Element) | null>(null);
  const [status, setStatus] = createSignal("Starting…");

  // Opened from the playground's menu, it can be closed mid-run: stop there.
  let closed = false;
  onCleanup(() => (closed = true));
  void run(props.only, setCurrent, setStatus, () => closed);

  return (
    <View style={{ flex: 1, paddingTop: 48, paddingHorizontal: 8, backgroundColor: "white" }}>
      <Text testID="bench-status" style={{ fontSize: 14, color: "#666", marginBottom: 4 }}>
        {status()}
      </Text>
      {(() => {
        const view = current();
        // Untracked: the scenario's own signals must update its nodes, not rebuild the view.
        return view ? untrack(view) : null;
      })()}
    </View>
  );
}

interface Scenario {
  name: string;
  /** Builds the scenario's state and view. Steps run after the view has mounted. */
  setup(): { view: () => JSX.Element; step(i: number): string | void };
  /** Milliseconds between steps; must exceed the mount time. */
  gap?: number;
}

const WARMUP = 5;
const RUNS = 30;
const DEFAULT_GAP = 150;
const ROWS = 1000;
const PRESSABLES = 200;

/** One step: when it wrote, its commits, and when the next action began (end of its window). */
interface Sample {
  scenario: string;
  t0: number;
  until: number;
  commits: CommitStats[];
}

async function run(
  only: string | undefined,
  setCurrent: (view: () => (() => JSX.Element) | null) => void,
  setStatus: (status: string) => void,
  closed: () => boolean,
): Promise<void> {
  const samples: Sample[] = [];
  let active: CommitStats[] | null = null;
  const stopObserving = observeCommits((stats) => active?.push(stats));
  await sleep(500); // Let the first mount settle.

  for (const scenario of SCENARIOS) {
    if (only && scenario.name !== only) continue;
    setStatus(scenario.name);
    const { view, step } = scenario.setup();
    setCurrent(() => view);
    const gap = scenario.gap ?? DEFAULT_GAP;
    await sleep(gap * 2);
    let previous: Sample | undefined;
    for (let i = 0; i < WARMUP + RUNS; i++) {
      await sleep(gap);
      if (closed()) {
        stopObserving();
        return;
      }
      const commits: CommitStats[] = (active = []);
      const t0 = performance.now();
      if (previous) previous.until = t0;
      const name = step(i) ?? scenario.name;
      // Solid flushes, and we commit, in this task's microtasks; the next timer comes after.
      await sleep(0);
      active = null;
      previous = { scenario: name, t0, until: Infinity, commits };
      if (i >= WARMUP) samples.push(previous);
    }
    await sleep(gap); // The last step's mount, before teardown commits.
    if (previous) previous.until = performance.now();
    setCurrent(() => null);
    await sleep(gap * 2);
  }

  stopObserving();
  setStatus("Done");
  for (const { scenario, t0, until, commits } of samples) {
    const first = commits[0];
    const last = commits.at(-1);
    const sum = (key: "created" | "cloned") => commits.reduce((n, c) => n + c[key], 0);
    // One line per sample; scripts/bench.mjs parses it.
    console.log(
      first && last
        ? `[SolidBench] sample ${scenario} t0=${f(t0)} until=${f(until)} start=${f(first.start)} built=${f(last.built)} end=${f(last.end)} commits=${commits.length} created=${sum("created")} cloned=${sum("cloned")}`
        : `[SolidBench] sample ${scenario} t0=${f(t0)} until=${f(until)} commits=0`,
    );
  }
  console.log("[SolidBench] done");
}

const f = (ms: number) => ms.toFixed(3);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let nextId = 1;

interface Row {
  id: number;
  label: Accessor<string>;
  setLabel(label: string): void;
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, () => {
    const id = nextId++;
    const [label, setLabel] = createSignal(`Row ${id}`);
    return { id, label, setLabel: (value: string) => setLabel(value) };
  });
}

function RowList(props: { rows: Row[] }) {
  return (
    <View>
      <For each={props.rows}>
        {(row) => (
          <View style={{ flexDirection: "row", paddingVertical: 1 }}>
            <Text style={{ width: 60, fontSize: 9 }}>{row.id}</Text>
            <Text style={{ fontSize: 9 }}>{row.label()}</Text>
          </View>
        )}
      </For>
    </View>
  );
}

/** `RowList` with its styles from `StyleSheet.create`, hoisted as RN recommends (docs/styling.md). */
function SheetRowList(props: { rows: Row[] }) {
  return (
    <View>
      <For each={props.rows}>
        {(row) => (
          <View style={sheet.row}>
            <Text style={sheet.id}>{row.id}</Text>
            <Text style={sheet.label}>{row.label()}</Text>
          </View>
        )}
      </For>
    </View>
  );
}

/** `SheetRowList` with three colors per row: what converting colors costs per mount. */
function ColorRowList(props: { rows: Row[] }) {
  return (
    <View>
      <For each={props.rows}>
        {(row) => (
          <View style={colors.row}>
            <Text style={colors.id}>{row.id}</Text>
            <Text style={colors.label}>{row.label()}</Text>
          </View>
        )}
      </For>
    </View>
  );
}

const colors = StyleSheet.create({
  row: { flexDirection: "row", paddingVertical: 1, backgroundColor: "#eef1f5", borderBottomColor: "rgba(0,0,0,0.1)" },
  id: { width: 60, fontSize: 9, color: "#555" },
  label: { fontSize: 9, color: "rgb(20, 30, 40)" },
});

/** Big static card styles, with keys RN converts (boxShadow, filter, transform strings) and colors. */
const cards = StyleSheet.create({
  card: {
    width: 30,
    height: 12,
    margin: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.1)",
    backgroundColor: "#eef1f5",
    boxShadow: "0 1px 2px rgba(0,0,0,0.2)",
    filter: "brightness(0.95)",
    transform: "rotate(2deg) scale(0.98)",
    transformOrigin: "left top",
  },
});

const sheet = StyleSheet.create({
  row: { flexDirection: "row", paddingVertical: 1 },
  id: { width: 60, fontSize: 9 },
  label: { fontSize: 9 },
});

/** A list scenario over `initial` rows; `step` gets the current rows and returns the next. */
function listScenario(
  name: string,
  initial: number,
  step: (rows: Row[], i: number) => Row[] | void,
  gap?: number,
): Scenario {
  return {
    name,
    gap,
    setup() {
      const [rows, setRows] = createSignal(makeRows(initial));
      return {
        view: () => <RowList rows={rows()} />,
        step(i) {
          const next = step(rows(), i);
          if (next) setRows(next);
        },
      };
    },
  };
}

function Deep(props: { depth: number; color: string }): JSX.Element {
  return props.depth === 0 ? (
    <View style={{ width: 20, height: 20, backgroundColor: props.color }} />
  ) : (
    <View style={{ padding: 0 }}>
      <Deep depth={props.depth - 1} color={props.color} />
    </View>
  );
}

const SCENARIOS: Scenario[] = [
  {
    // The fixed cost of one update: one text prop on a small screen.
    name: "counter",
    setup() {
      const [count, setCount] = createSignal(0);
      return {
        view: () => (
          <View>
            <Text>Count: {count()}</Text>
          </View>
        ),
        step: (i) => void setCount(i + 1),
      };
    },
  },
  {
    // A prop change 50 views down: the clone path is the whole depth.
    name: "deep-50-prop",
    setup() {
      const [color, setColor] = createSignal("red");
      return {
        view: () => <Deep depth={50} color={color()} />,
        step: (i) => void setColor(i % 2 ? "red" : "blue"),
      };
    },
  },
  {
    // Alternates creating 1,000 rows and clearing them.
    name: "list-create-clear",
    gap: 600,
    setup() {
      const [rows, setRows] = createSignal<Row[]>([]);
      return {
        view: () => <RowList rows={rows()} />,
        step(i) {
          const create = i % 2 === 0;
          setRows(create ? makeRows(ROWS) : []);
          return create ? "list-create-1k" : "list-clear-1k";
        },
      };
    },
  },
  {
    // list-create-clear with hoisted styles (StyleSheet.create) instead of inline literals.
    name: "sheet-create-clear",
    gap: 600,
    setup() {
      const [rows, setRows] = createSignal<Row[]>([]);
      return {
        view: () => <SheetRowList rows={rows()} />,
        step(i) {
          const create = i % 2 === 0;
          setRows(create ? makeRows(ROWS) : []);
          return create ? "sheet-create-1k" : "sheet-clear-1k";
        },
      };
    },
  },
  {
    // sheet-create-clear with colors in the styles (see ColorRowList).
    name: "color-create-clear",
    gap: 600,
    setup() {
      const [rows, setRows] = createSignal<Row[]>([]);
      return {
        view: () => <ColorRowList rows={rows()} />,
        step(i) {
          const create = i % 2 === 0;
          setRows(create ? makeRows(ROWS) : []);
          return create ? "color-create-1k" : "color-clear-1k";
        },
      };
    },
  },
  {
    // One key that changes over a big static style, on 200 views: `[cards.card, { opacity }]`.
    name: "card-opacity",
    setup() {
      const [opacity, setOpacity] = createSignal(1);
      const ids = Array.from({ length: PRESSABLES }, (_, i) => i);
      return {
        view: () => (
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            <For each={ids}>{() => <View style={[cards.card, { opacity: opacity() }]} />}</For>
          </View>
        ),
        step: (i) => void setOpacity(i % 2 ? 1 : 0.5),
      };
    },
  },
  {
    // Alternates creating 200 pressable rows and clearing them: what a press costs to mount and
    // unmount (a gesture handler and its detector each, since docs/gestures.md).
    name: "pressables-create-clear",
    gap: 600,
    setup() {
      const [rows, setRows] = createSignal<Row[]>([]);
      return {
        view: () => (
          <View>
            <For each={rows()}>
              {(row) => (
                <Pressable style={{ flexDirection: "row", paddingVertical: 1 }} onPress={() => row.setLabel("pressed")}>
                  <Text style={{ fontSize: 9 }}>{row.label()}</Text>
                </Pressable>
              )}
            </For>
          </View>
        ),
        step(i) {
          const create = i % 2 === 0;
          setRows(create ? makeRows(PRESSABLES) : []);
          return create ? "pressables-create-200" : "pressables-clear-200";
        },
      };
    },
  },
  listScenario("list-append-1k", ROWS, (rows) => [...rows, ...makeRows(1)]),
  listScenario("list-remove-first-1k", ROWS + WARMUP + RUNS, (rows) => rows.slice(1)),
  listScenario("list-swap-1k", ROWS, (rows) => {
    const next = [...rows];
    [next[1], next[ROWS - 2]] = [next[ROWS - 2]!, next[1]!];
    return next;
  }),
  listScenario("list-reverse-1k", ROWS, (rows) => [...rows].reverse(), 300),
  listScenario("list-update-every-10th-1k", ROWS, (rows, i) => {
    for (let r = 0; r < rows.length; r += 10) rows[r]!.setLabel(`Row ${rows[r]!.id} (${i})`);
  }),
];
