/**
 * The UI-thread layer in tests: the host runs in the test's own runtime, with an applier that
 * records what native would do. Worklets aren't serialized; JS's ops reach the host when the
 * renderer commits, as in the app.
 */
import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { installUIHost, type MeasuredLayout, type UIHost, type UIUpdate } from "./host";
import { setUILayerBridge } from "./layer";

/** One `apply` call: what native would have been asked to commit. */
export interface AppliedBatch {
  /** Per node (by tag): the props applied. */
  updates: { tag: number; props: Record<string, unknown> }[];
}

/** One `collect` call: the registry emptied for `surfaces`, then `updates` committed. */
export interface CollectedBatch {
  surfaces: number[];
  updates: { tag: number; props: Record<string, unknown> }[];
}

export interface TestUILayer {
  /** Every batch applied, oldest first. */
  readonly applied: AppliedBatch[];
  /** Every registry collection, oldest first. */
  readonly collected: CollectedBatch[];
  /** Every listen/unlisten asked of native, oldest first. */
  readonly listening: [op: "listen" | "unlisten", tag: number, type: string, consume?: boolean][];
  /** Every text write asked of native: `[tag, eventCount, text (null: kept), start, end, endComposing, deferred]`. */
  readonly texts: [tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean][];
  /**
   * Native's side of each text input, by tag, as a test sets it: the event count it has seen
   * (a write with an older one is refused), the keyboard's composing word, and its kind
   * (`UIApplier.inputKind`; unset: -1).
   */
  readonly textInputs: Map<number, { eventCount?: number; composing?: [number, number] | null; busy?: boolean; kind?: number }>;
  /** Every relayout asked of native, by tag. */
  readonly relayouts: number[];
  /** Each node's layout as native's `measure` reports it, by tag: set it for `measure(ref)` (zeros if unset). */
  readonly layouts: Map<number, MeasuredLayout>;
  /** Every view command sent from the UI thread: `[tag, name, args]`, oldest first. */
  readonly commands: [tag: number, name: string, args: unknown[]][];
  /** The host, on the (test's) UI runtime. */
  readonly host: UIHost;
  /** Delivers a native event (`topScroll`, ...) for node `tag`, as the UI thread would. */
  emit(tag: number, type: string, payload: unknown, target?: number): void;
  /** Runs `work` as if on the UI runtime, e.g. a gesture or frame callback setting UI values. */
  run(work: () => void): void;
  /** Whether code runs "on the UI runtime" now (inside `run`). */
  onUIThread(): boolean;
  /**
   * What crossing to the UI runtime does to values (worklets' serialization): another package
   * that crosses its own (animated's UI values) sets it.
   */
  setCrossing(crossing: (value: unknown) => unknown): void;
}

export function installTestUILayer(): TestUILayer {
  const applied: AppliedBatch[] = [];
  const collected: CollectedBatch[] = [];
  const listening: TestUILayer["listening"][number][] = [];
  const texts: TestUILayer["texts"][number][] = [];
  const textInputs: TestUILayer["textInputs"] = new Map();
  const relayouts: number[] = [];
  const layouts: TestUILayer["layouts"] = new Map();
  const commands: TestUILayer["commands"][number][] = [];
  const tagOf = (target: object) => (target as { tag: number }).tag;
  const batch = (updates: UIUpdate[]) => updates.map(([target, props]) => ({ tag: tagOf(target), props }));
  installUIHost({
    apply: (updates) => void applied.push({ updates: batch(updates) }),
    collect: (surfaces, updates) => void collected.push({ surfaces, updates: batch(updates) }),
    listen: (target, type, consume) => void listening.push(["listen", tagOf(target), type, consume]),
    unlisten: (target, type) => void listening.push(["unlisten", tagOf(target), type]),
    takeEvent: () => undefined,
    writeText(target, eventCount, text, start, end, endComposing, deferred) {
      const tag = tagOf(target);
      const native = textInputs.get(tag);
      if (!deferred && native?.eventCount !== undefined && eventCount < native.eventCount) return 0;
      texts.push([tag, eventCount, text, start, end, endComposing, deferred]);
      if (native && endComposing) native.composing = null;
      return 1;
    },
    composing: (target) => textInputs.get(tagOf(target))?.composing ?? null,
    textBusy: (target) => textInputs.get(tagOf(target))?.busy ?? false,
    inputKind: (target) => textInputs.get(tagOf(target))?.kind ?? -1,
    relayout: (target) => void relayouts.push(tagOf(target)),
    // Like FakeFabric: a node with no layout set measures as zeros.
    measure: (target) => layouts.get(tagOf(target)) ?? { x: 0, y: 0, width: 0, height: 0, pageX: 0, pageY: 0 },
    command: (target, name, args) => void commands.push([tagOf(target), name, args]),
  });
  const host = (globalThis as { __solidUI?: UIHost }).__solidUI!;
  let onUI = false;
  let crossing: (value: unknown) => unknown = (value) => value;

  const run = (work: () => void) => {
    const was = onUI;
    onUI = true;
    try {
      work();
    } finally {
      onUI = was;
    }
  };

  setUILayerBridge({
    deliver: (ops) => run(() => host.receive(crossing(ops) as (readonly unknown[])[])),
    runSync: (fn, args) => {
      let result!: ReturnType<typeof fn>;
      run(() => void (result = fn(...(crossing(args) as typeof args))));
      return result;
    },
    // Like runOnUIAsync: a later task, then the result back on JS.
    runAsync: (fn, args) =>
      new Promise((resolve, reject) =>
        setTimeout(() => {
          try {
            let result!: ReturnType<typeof fn>;
            run(() => void (result = fn(...(crossing(args) as typeof args))));
            resolve(result);
          } catch (error) {
            reject(error);
          }
        }, 0),
      ),
    target: (node: HostNode) => ({ tag: node.tag, surfaceId: 1 }),
  });

  const emit = (tag: number, type: string, payload: unknown, target = tag) => run(() => host.dispatch({ tag, target, type, payload }));

  return {
    applied,
    collected,
    listening,
    texts,
    textInputs,
    relayouts,
    layouts,
    commands,
    host,
    emit,
    run,
    onUIThread: () => onUI,
    setCrossing: (next) => void (crossing = next),
  };
}
