import { receiveFromUI, setUIBridge, type UIBridge } from "./core";
import { installUIGraph, type UIGraph, type UIRefData } from "./graph";
import { installTestUILayer, type TestUILayer } from "@vipierozan99/solid-native-core/ui/testing";

export type { AppliedBatch, CollectedBatch } from "@vipierozan99/solid-native-core/ui/testing";

export interface TestUIThread extends Omit<TestUILayer, "host" | "setCrossing" | "onUIThread"> {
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
  /** The value graph, with the host's count of nodes with UI-thread handlers. */
  readonly graph: UIGraph & { readonly size: UIGraph["size"] & { listening: number } };
  /** Runs the requested frame callbacks with a timestamp `ms` after the last frame (default 16). */
  frame(ms?: number): void;
  /** Runs frames 16 ms apart until nothing requests one (at most `limit`); returns how many ran. */
  frames(limit?: number): number;
  /**
   * Lets `ms` pass on the UI thread, a frame every 16 ms: an animation started before is that far
   * along (its first frame starts its clock, as on device).
   */
  advance(ms: number): void;
}

/**
 * Runs the UI graph in the test's own runtime, with an applier that records what native would
 * do. Worklets aren't serialized: a handle called inside a memo reads the graph directly, and
 * JS's changes reach the graph when the renderer commits, as in the app.
 */
export function installTestUIThread(): TestUIThread {
  const layer = installTestUILayer();
  const progress: [id: number, value: number][] = [];
  const transitions = new Map<number, object | null>();
  const sharedStarts: [tag: number, start: Record<string, unknown>][] = [];
  const sharedSources = new Map<number, number | null>();
  const sharedEndListeners: ((tag: number) => void)[] = [];
  let frameCallbacks: ((timestamp: number) => void)[] = [];
  let now = 0;
  installUIGraph({
    // Like scheduleOnRN: a later JS task.
    notify: (values) => void setTimeout(() => receiveFromUI(values), 0),
    requestFrame: (callback) => void frameCallbacks.push(callback),
    progress: (id: number, value: number) => void progress.push([id, value]),
  });
  const values = (globalThis as { __solidAnimated?: UIGraph }).__solidAnimated!;
  const graph: TestUIThread["graph"] = {
    inUI: true,
    reader: values.reader,
    receive: values.receive,
    flush: values.flush,
    get size() {
      return { ...values.size, listening: layer.host.size.listening };
    },
  };
  const refs = new WeakMap<object, UIRefData>();

  // What worklets' serialization does to handles on the way to the UI runtime.
  const toUI = (value: unknown): unknown => {
    if (typeof value === "function" && refs.has(value)) return values.reader(refs.get(value)!);
    if (Array.isArray(value)) return value.map(toUI);
    if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
      const out: Record<string, unknown> = {};
      for (const key in value) out[key] = toUI((value as Record<string, unknown>)[key]);
      return out;
    }
    return value;
  };
  layer.setCrossing(toUI);

  const bridge: UIBridge = {
    register: (handle, data) => void refs.set(handle, data),
    uiGraph: () => values,
    onUIThread: () => layer.onUIThread(),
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
    layer.run(() => {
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

  const advance = (ms: number) => {
    for (let left = ms; left > 0; left -= 16) frame(Math.min(16, left));
  };

  const endShared = (tag: number) => {
    for (const listener of sharedEndListeners) listener(tag);
  };
  const { host: _host, setCrossing: _setCrossing, onUIThread: _onUIThread, ...rest } = layer;
  return { ...rest, progress, transitions, sharedStarts, sharedSources, endShared, graph, frame, frames, advance };
}
