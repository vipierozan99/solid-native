import type { HostNode } from "@solid-native/renderer";
import { receiveFromUI, setUIBridge, type UIBridge } from "./core";
import { installUIGraph, type UIGraph, type UIOp, type UIRefData, type UIUpdate } from "./graph";

/** One `apply` call the graph made: what native would have been asked to do. */
export interface AppliedBatch {
  /** Per node (by tag): the props applied and whether any affects layout. */
  updates: { tag: number; props: Record<string, unknown>; layout: boolean }[];
  /** True when JS's changes asked for a commit after the JS commit (§9.1). */
  commit: boolean;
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
  /** Every responder change the graph asked native for: `[tag, on]`. */
  readonly responder: [tag: number, on: boolean][];
  /** Every text write the graph asked native for: `[tag, eventCount, text, start, end]`. */
  readonly texts: [tag: number, eventCount: number, text: string, start: number, end: number][];
  /** Every relayout the graph asked native for, by tag. */
  readonly relayouts: number[];
  /** Layout transition configs sent to native, by tag (null: cleared), oldest first. */
  readonly layoutTransitions: [tag: number, config: object | null][];
  /** Shared transition starts sent to native, oldest first. */
  readonly sharedStarts: [tag: number, rect: { x: number; y: number; width: number; height: number }, config: object][];
  /** Overlays registered with native: `[surfaceId, tag]`. */
  readonly overlays: [surfaceId: number, tag: number][];
  /** Progress values sent to native's layout transitions: `[id, value]`, oldest first. */
  readonly progress: [id: number, value: number][];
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
  const responder: [tag: number, on: boolean][] = [];
  const texts: [tag: number, eventCount: number, text: string, start: number, end: number][] = [];
  const relayouts: number[] = [];
  const layoutTransitions: [tag: number, config: object | null][] = [];
  const sharedStarts: [tag: number, rect: { x: number; y: number; width: number; height: number }, config: object][] = [];
  const overlays: [surfaceId: number, tag: number][] = [];
  const progress: [id: number, value: number][] = [];
  let frameCallbacks: ((timestamp: number) => void)[] = [];
  let now = 0;
  installUIGraph({
    apply(updates: UIUpdate[], commit: boolean) {
      applied.push({
        commit,
        updates: updates.map(([target, props, layout]) => ({ tag: (target as { tag: number }).tag, props, layout })),
      });
    },
    listen: (target: object, type: string, consume: boolean) =>
      void listening.push(["listen", (target as { tag: number }).tag, type, consume]),
    unlisten: (target: object, type: string) => void listening.push(["unlisten", (target as { tag: number }).tag, type]),
    takeEvent: () => undefined,
    setResponder: (target: object, on: boolean) => void responder.push([(target as { tag: number }).tag, on]),
    setText: (target: object, eventCount: number, text: string, start: number, end: number) =>
      void texts.push([(target as { tag: number }).tag, eventCount, text, start, end]),
    relayout: (target: object) => void relayouts.push((target as { tag: number }).tag),
    progress: (id: number, value: number) => void progress.push([id, value]),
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
    target: (node: HostNode) => ({ tag: node.tag, surfaceId: 1 }),
    uiGraph: () => graph,
    onUIThread: () => onUI,
    setLayoutTransition: (tag, config) => void layoutTransitions.push([tag, config]),
    setSharedTransitionStart: (tag, rect, config) => void sharedStarts.push([tag, rect, config]),
    setTransitionOverlay: (surfaceId, tag) => void overlays.push([surfaceId, tag]),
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

  return { applied, collected, listening, responder, texts, relayouts, layoutTransitions, sharedStarts, overlays, progress, graph, run, frame, frames, emit };
}
