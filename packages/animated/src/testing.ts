import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { receiveFromUI, setUIBridge, type UIBridge } from "./core";
import { installUIGraph, type UIGraph, type UIOp, type UIRefData, type UIUpdate } from "./graph";

/** One `apply` call the graph made: what native would have been asked to do. */
export interface AppliedBatch {
  /** Per node (by tag): the props applied. */
  updates: { tag: number; props: Record<string, unknown> }[];
}

/** One `collect` call: the registry emptied for `surfaces`, then `updates` committed. */
export interface CollectedBatch {
  surfaces: number[];
  updates: { tag: number; props: Record<string, unknown> }[];
}

export interface TestUIThread {
  /** Every batch the graph applied, oldest first. */
  readonly applied: AppliedBatch[];
  /** Every registry collection, oldest first. */
  readonly collected: CollectedBatch[];
  /** Every listen/unlisten the graph asked native for, oldest first. */
  readonly listening: [op: "listen" | "unlisten", tag: number, type: string, consume?: boolean][];
  /** Every text write the graph asked native for: `[tag, eventCount, text (null: kept), start, end, endComposing, deferred]`. */
  readonly texts: [tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean][];
  /**
   * Native's side of each text input, by tag, as a test sets it: the event count it has seen
   * (a write with an older one is refused) and the keyboard's composing word.
   */
  readonly textInputs: Map<number, { eventCount?: number; composing?: [number, number] | null; busy?: boolean }>;
  /** Every relayout the graph asked native for, by tag. */
  readonly relayouts: number[];
  /** Each node's layout as native's `measure` reports it, by tag: set it for `measure(ref)` (zeros if unset). */
  readonly layouts: Map<number, { x: number; y: number; width: number; height: number; pageX: number; pageY: number }>;
  /** Every view command sent from the UI thread: `[tag, name, args]`, oldest first. */
  readonly commands: [tag: number, name: string, args: unknown[]][];
  /** Progress values sent to native's layout transitions: `[id, value]`, oldest first. */
  readonly progress: [id: number, value: number][];
  /** Each node's layout transition config as native has it (`setTransition`), by tag. */
  readonly transitions: Map<number, object | null>;
  /** Every shared start native was given: `[tag, start]`, oldest first. */
  readonly sharedStarts: [tag: number, start: Record<string, unknown>][];
  /** For each shared start, by the flying view's tag: the tag of the view it flies from, if any. */
  readonly sharedSources: Map<number, number | null>;
  /** Ends `tag`'s shared transition, as native does when it lands. */
  endShared(tag: number): void;
  /** Delivers a native event (`topScroll`, ...) for node `tag`, as the UI thread would. */
  emit(tag: number, type: string, payload: unknown, target?: number): void;
  readonly graph: UIGraph;
  /** Runs `work` as if on the UI runtime, e.g. a gesture or frame callback setting UI values. */
  run(work: () => void): void;
  /** Runs the requested frame callbacks with a timestamp `ms` after the last frame (default 16). */
  frame(ms?: number): void;
  /** Runs frames 16 ms apart until nothing requests one (at most `limit`); returns how many ran. */
  frames(limit?: number): number;
}

/**
 * Runs the UI graph in the test's own runtime, with an applier that records what native would
 * do. Worklets aren't serialized: a handle called inside a memo reads the graph directly, and
 * JS's changes reach the graph when the renderer commits, as in the app.
 */
export function installTestUIThread(): TestUIThread {
  const applied: AppliedBatch[] = [];
  const collected: CollectedBatch[] = [];
  const listening: [op: "listen" | "unlisten", tag: number, type: string, consume?: boolean][] = [];
  const texts: TestUIThread["texts"][number][] = [];
  const textInputs: TestUIThread["textInputs"] = new Map();
  const relayouts: number[] = [];
  const progress: [id: number, value: number][] = [];
  const layouts: TestUIThread["layouts"] = new Map();
  const commands: [tag: number, name: string, args: unknown[]][] = [];
  const transitions = new Map<number, object | null>();
  const sharedStarts: [tag: number, start: Record<string, unknown>][] = [];
  const sharedSources = new Map<number, number | null>();
  const sharedEndListeners: ((tag: number) => void)[] = [];
  let frameCallbacks: ((timestamp: number) => void)[] = [];
  let now = 0;
  installUIGraph({
    apply(updates: UIUpdate[]) {
      applied.push({ updates: updates.map(([target, props]) => ({ tag: (target as { tag: number }).tag, props })) });
    },
    listen: (target: object, type: string, consume: boolean) =>
      void listening.push(["listen", (target as { tag: number }).tag, type, consume]),
    unlisten: (target: object, type: string) => void listening.push(["unlisten", (target as { tag: number }).tag, type]),
    takeEvent: () => undefined,
    writeText(target: object, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean) {
      const tag = (target as { tag: number }).tag;
      const native = textInputs.get(tag);
      if (!deferred && native?.eventCount !== undefined && eventCount < native.eventCount) return 0;
      texts.push([tag, eventCount, text, start, end, endComposing, deferred]);
      if (native && endComposing) native.composing = null;
      return 1;
    },
    composing: (target: object) => textInputs.get((target as { tag: number }).tag)?.composing ?? null,
    textBusy: (target: object) => textInputs.get((target as { tag: number }).tag)?.busy ?? false,
    relayout: (target: object) => void relayouts.push((target as { tag: number }).tag),
    progress: (id: number, value: number) => void progress.push([id, value]),
    // Like FakeFabric: a node with no layout set measures as zeros.
    measure: (target: object) =>
      layouts.get((target as { tag: number }).tag) ?? { x: 0, y: 0, width: 0, height: 0, pageX: 0, pageY: 0 },
    command: (target: object, name: string, args: unknown[]) => void commands.push([(target as { tag: number }).tag, name, args]),
    collect(surfaces: number[], updates: UIUpdate[]) {
      collected.push({
        surfaces,
        updates: updates.map(([target, props]) => ({ tag: (target as { tag: number }).tag, props })),
      });
    },
  }, {
    // Like scheduleOnRN: a later JS task.
    notify: (values) => void setTimeout(() => receiveFromUI(values), 0),
    requestFrame: (callback) => void frameCallbacks.push(callback),
  });
  const graph = (globalThis as { __solidUI?: UIGraph }).__solidUI!;
  const refs = new WeakMap<object, UIRefData>();
  let onUI = false;

  // What worklets' serialization does to handles on the way to the UI runtime.
  const toUI = (value: unknown): unknown => {
    if (typeof value === "function" && refs.has(value)) return graph.reader(refs.get(value)!);
    if (Array.isArray(value)) return value.map(toUI);
    if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      const out: Record<string, unknown> = {};
      for (const key in value) out[key] = toUI((value as Record<string, unknown>)[key]);
      return out;
    }
    return value;
  };

  const run = (work: () => void) => {
    const was = onUI;
    onUI = true;
    try {
      work();
    } finally {
      onUI = was;
    }
  };

  const bridge: UIBridge = {
    register: (handle, data) => void refs.set(handle, data),
    deliver: (ops: UIOp[]) => run(() => graph.receive(toUI(ops) as UIOp[])),
    runSync: (fn, args) => {
      let result!: ReturnType<typeof fn>;
      run(() => void (result = fn(...(toUI(args) as typeof args))));
      return result;
    },
    // Like runOnUIAsync: a later task, then the result back on JS.
    runAsync: (fn, args) =>
      new Promise((resolve, reject) =>
        setTimeout(() => {
          try {
            let result!: ReturnType<typeof fn>;
            run(() => void (result = fn(...(toUI(args) as typeof args))));
            resolve(result);
          } catch (error) {
            reject(error);
          }
        }, 0),
      ),
    target: (node: HostNode) => ({ tag: node.tag, surfaceId: 1 }),
    uiGraph: () => graph,
    onUIThread: () => onUI,
    installTransitions: () => {},
    setTransition: (node, _shadow, config) => void transitions.set(node.tag, config),
    setSharedStart: (node, _shadow, start, source) => {
      sharedStarts.push([node.tag, start as Record<string, unknown>]);
      sharedSources.set(node.tag, source?.node.tag ?? null);
    },
    onSharedEnd: (listener) => void sharedEndListeners.push(listener),
  };
  setUIBridge(bridge);
  const frame = (ms = 16) => {
    now += ms;
    const callbacks = frameCallbacks;
    frameCallbacks = [];
    run(() => {
      for (const callback of callbacks) callback(now);
    });
  };
  const frames = (limit = 1000) => {
    let count = 0;
    while (frameCallbacks.length > 0 && count < limit) {
      frame();
      count++;
    }
    return count;
  };

  const emit = (tag: number, type: string, payload: unknown, target = tag) =>
    run(() => graph.dispatch({ tag, target, type, payload }));

  const endShared = (tag: number) => {
    for (const listener of sharedEndListeners) listener(tag);
  };
  return { applied, collected, listening, texts, textInputs, relayouts, progress, layouts, commands, transitions, sharedStarts, sharedSources, endShared, graph, run, frame, frames, emit };
}
