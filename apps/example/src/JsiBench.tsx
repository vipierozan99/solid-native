import { createSignal, For } from "solid-js";
import { Text, View } from "@vipierozan99/solid-native-core";

/**
 * Per-call costs of Fabric's JSI binding (`nativeFabricUIManager`), to size M2's binding
 * (docs/benchmark.md, "JSI call costs"). Each case runs `OPS` operations per round; the
 * result is ns per operation, median over `ROUNDS` rounds. Nodes are created and never
 * committed, so nothing reaches the screen.
 */
const OPS = 2000;
const ROUNDS = 15;
const WARMUP = 3;
// Surface ids start at 1; createNode only uses it for the props parser context.
const ROOT_TAG = 1;

type Fabric = Record<string, any>;

interface Case {
  name: string;
  /** Runs once before each round's timing; what it returns goes to `run`. */
  prepare?: (fabric: Fabric) => unknown;
  /** Performs `OPS` operations. */
  run: (fabric: Fabric, prepared: any) => unknown;
  /** Operations per `run`, if not `OPS`. */
  ops?: number;
}

const handle = {};
let tag = 1_000_001;
const nextTag = () => (tag += 2);
const style = () => ({ flexDirection: "row", paddingVertical: 1 });

function jsAdd(a: number, b: number): number {
  return a + b;
}

const CASES: Case[] = [
  {
    name: "js-call",
    run() {
      let x = 0;
      for (let i = 0; i < OPS; i++) x = jsAdd(x, i);
      return x;
    },
  },
  {
    name: "hostobject-get-number",
    run(f) {
      let x = 0;
      for (let i = 0; i < OPS; i++) x += f.unstable_DefaultEventPriority;
      return x;
    },
  },
  {
    name: "hostobject-get-function",
    run(f) {
      let x;
      for (let i = 0; i < OPS; i++) x = f.appendChild;
      return x;
    },
  },
  {
    name: "jsi-call-cached",
    prepare: (f) => f.unstable_getCurrentEventPriority,
    run(_, call) {
      let x = 0;
      for (let i = 0; i < OPS; i++) x += call();
      return x;
    },
  },
  {
    name: "jsi-call-uncached",
    run(f) {
      let x = 0;
      for (let i = 0; i < OPS; i++) x += f.unstable_getCurrentEventPriority();
      return x;
    },
  },
  {
    name: "createNode-view-empty",
    prepare: (f) => f.createNode,
    run(_, createNode) {
      for (let i = 0; i < OPS; i++) createNode(nextTag(), "RCTView", ROOT_TAG, {}, handle);
    },
  },
  {
    name: "createNode-view-style",
    prepare: (f) => f.createNode,
    run(_, createNode) {
      for (let i = 0; i < OPS; i++) createNode(nextTag(), "RCTView", ROOT_TAG, style(), handle);
    },
  },
  {
    name: "createNode-view-style-uncached",
    run(f) {
      for (let i = 0; i < OPS; i++) f.createNode(nextTag(), "RCTView", ROOT_TAG, style(), handle);
    },
  },
  {
    name: "createNode-text",
    prepare: (f) => f.createNode,
    run(_, createNode) {
      for (let i = 0; i < OPS; i++) createNode(nextTag(), "RCTText", ROOT_TAG, { width: 60, fontSize: 9 }, handle);
    },
  },
  {
    name: "createNode-rawtext",
    prepare: (f) => f.createNode,
    run(_, createNode) {
      for (let i = 0; i < OPS; i++) createNode(nextTag(), "RCTRawText", ROOT_TAG, { text: "Row 1" }, handle);
    },
  },
  {
    name: "appendChild",
    prepare(f) {
      const parent = f.createNode(nextTag(), "RCTView", ROOT_TAG, {}, handle);
      const children = Array.from({ length: OPS }, () => f.createNode(nextTag(), "RCTView", ROOT_TAG, {}, handle));
      return { appendChild: f.appendChild, parent, children };
    },
    run(_, { appendChild, parent, children }) {
      for (let i = 0; i < OPS; i++) appendChild(parent, children[i]);
    },
  },
  {
    name: "cloneNodeWithNewProps",
    prepare(f) {
      const node = f.createNode(nextTag(), "RCTView", ROOT_TAG, style(), handle);
      return { clone: f.cloneNodeWithNewProps, node };
    },
    run(_, { clone, node }) {
      for (let i = 0; i < OPS; i++) clone(node, { paddingVertical: i & 7 });
    },
  },
  {
    // What JS would pay per op in a command-buffer design: four ints and one props slot.
    name: "buffer-encode",
    prepare: () => ({ ints: new Int32Array(OPS * 4), side: new Array(OPS) }),
    run(_, { ints, side }) {
      for (let i = 0, j = 0; i < OPS; i++, j += 4) {
        ints[j] = 1;
        ints[j + 1] = nextTag();
        ints[j + 2] = 3;
        side[i] = style();
        ints[j + 3] = i;
      }
    },
  },
  // One benchmark row as M1 builds it: 5 createNode and 5 appendChild (the last into the list).
  ...[true, false].map<Case>((cached) => ({
    name: cached ? "row-build-cached" : "row-build-uncached",
    ops: OPS / 10,
    prepare: (f) => f.createNode(nextTag(), "RCTView", ROOT_TAG, {}, handle),
    run(f, list) {
      const createNode = cached ? f.createNode : null;
      const appendChild = cached ? f.appendChild : null;
      const c = (name: string, props: object) =>
        createNode ? createNode(nextTag(), name, ROOT_TAG, props, handle) : f.createNode(nextTag(), name, ROOT_TAG, props, handle);
      const a = (parent: unknown, child: unknown) => (appendChild ? appendChild(parent, child) : f.appendChild(parent, child));
      for (let i = 0; i < OPS / 10; i++) {
        const row = c("RCTView", style());
        const t1 = c("RCTText", { width: 60, fontSize: 9 });
        a(t1, c("RCTRawText", { text: String(i) }));
        const t2 = c("RCTText", { fontSize: 9 });
        a(t2, c("RCTRawText", { text: `Row ${i}` }));
        a(row, t1);
        a(row, t2);
        a(list, row);
      }
    },
  })),
];

/** The C++ variants in android/app/src/main/jni/SolidBench.cpp, if the module is installed. */
function solidBench(): Fabric | undefined {
  const g = globalThis as { nativeModuleProxy?: Record<string, { install(): void } | undefined>; __solidBench?: Fabric };
  if (!g.__solidBench) g.nativeModuleProxy?.SolidBench?.install();
  return g.__solidBench;
}

const createVariants = (b: Fabric): Case[] =>
  (["createNodeJsi", "createNodeDynamic", "createNodeKept"] as const).flatMap((fn) => [
    {
      name: `cpp-${fn}-view-style`,
      prepare: () => (b.release(), b[fn]),
      run(_: Fabric, create: any) {
        for (let i = 0; i < OPS; i++) create(nextTag(), "RCTView", ROOT_TAG, style(), handle);
      },
    },
    {
      name: `cpp-${fn}-text`,
      prepare: () => (b.release(), b[fn]),
      run(_: Fabric, create: any) {
        for (let i = 0; i < OPS; i++) create(nextTag(), "RCTText", ROOT_TAG, { width: 60, fontSize: 9 }, handle);
      },
    },
  ]);

// Strings the batch refers to by index; per-row texts are appended after these.
const NAMES = ["RCTView", "RCTText", "RCTRawText", "flexDirection", "row", "paddingVertical", "width", "fontSize", "text"];
const S = Object.fromEntries(NAMES.map((n, i) => [n, i])) as Record<string, number>;
const ROWS = OPS / 10;

/** One batch of ROWS benchmark rows, encoded and created in one call; per-node handles as M2 would have them. */
const batchCase = (b: Fabric): Case => ({
  name: "cpp-row-build-batch",
  ops: ROWS,
  prepare() {
    b.release();
    return {
      // 61 ints per row (5 creates, 5 appends), plus the list node.
      ints: new Int32Array(ROWS * 61 + 5),
      handles: Array.from({ length: ROWS * 5 + 1 }, () => ({})),
    };
  },
  run(_, { ints, handles }) {
    const strings = NAMES.slice();
    let n = 0;
    let h = 0;
    const create = (name: number, ...props: number[]) => {
      ints[n++] = 1;
      ints[n++] = nextTag();
      ints[n++] = name;
      ints[n++] = h++;
      ints[n++] = props.length / 3;
      for (const v of props) ints[n++] = v;
    };
    const append = (parent: number, child: number) => {
      ints[n++] = 2;
      ints[n++] = parent;
      ints[n++] = child;
    };
    const str = (text: string) => strings.push(text) - 1;
    create(S.RCTView!);
    for (let r = 0; r < ROWS; r++) {
      const base = 1 + r * 5;
      create(S.RCTView!, S.flexDirection!, 1, S.row!, S.paddingVertical!, 0, 1);
      create(S.RCTText!, S.width!, 0, 60, S.fontSize!, 0, 9);
      create(S.RCTRawText!, S.text!, 1, str(String(r)));
      create(S.RCTText!, S.fontSize!, 0, 9);
      create(S.RCTRawText!, S.text!, 1, str(`Row ${r}`));
      append(base + 1, base + 2);
      append(base + 3, base + 4);
      append(base, base + 1);
      append(base, base + 3);
      append(0, base);
    }
    return b.createBatch(ints.buffer, n, strings, handles, ROOT_TAG);
  },
});

/** The benchmark row, per call, with props read once into folly::dynamic. */
const dynamicRowCase = (b: Fabric): Case => ({
  name: "cpp-row-build-dynamic",
  ops: ROWS,
  prepare: (f) => ({ create: b.createNodeDynamic, appendChild: f.appendChild, list: f.createNode(nextTag(), "RCTView", ROOT_TAG, {}, handle) }),
  run(_, { create, appendChild, list }) {
    const c = (name: string, props: object) => create(nextTag(), name, ROOT_TAG, props, handle);
    for (let i = 0; i < ROWS; i++) {
      const row = c("RCTView", style());
      const t1 = c("RCTText", { width: 60, fontSize: 9 });
      appendChild(t1, c("RCTRawText", { text: String(i) }));
      const t2 = c("RCTText", { fontSize: 9 });
      appendChild(t2, c("RCTRawText", { text: `Row ${i}` }));
      appendChild(row, t1);
      appendChild(row, t2);
      appendChild(list, row);
    }
  },
});

function measure(fabric: Fabric, c: Case): { ns: number; min: number } {
  const per: number[] = [];
  for (let r = 0; r < WARMUP + ROUNDS; r++) {
    const prepared = c.prepare?.(fabric);
    const t = performance.now();
    c.run(fabric, prepared);
    const ns = ((performance.now() - t) * 1e6) / (c.ops ?? OPS);
    if (r >= WARMUP) per.push(ns);
  }
  per.sort((a, b) => a - b);
  return { ns: per[Math.floor(per.length / 2)]!, min: per[0]! };
}

export function JsiBench() {
  const [results, setResults] = createSignal<string[]>([]);
  setTimeout(() => {
    const fabric = (globalThis as { nativeFabricUIManager?: Fabric }).nativeFabricUIManager!;
    const lines: string[] = [];
    const b = solidBench();
    const cases = b ? [...CASES, ...createVariants(b), dynamicRowCase(b), batchCase(b)] : CASES;
    if (!b) console.log("[SolidJsi] SolidBench module missing; C++ variants skipped");
    for (const c of cases) {
      const { ns, min } = measure(fabric, c);
      const line = `${c.name} ns=${ns.toFixed(0)} min=${min.toFixed(0)}`;
      console.log(`[SolidJsi] ${line}`);
      lines.push(line);
    }
    b?.release();
    console.log("[SolidJsi] done");
    setResults(lines);
  }, 500);
  return (
    <View style={{ flex: 1, paddingTop: 48, paddingHorizontal: 8, backgroundColor: "white" }}>
      <Text style={{ fontSize: 14, color: "#666" }}>JSI call costs (ns per op)</Text>
      <For each={results()}>{(line) => <Text style={{ fontSize: 11 }}>{line}</Text>}</For>
    </View>
  );
}
