/**
 * A fake of Skia's native side for tests (Node has no Skia): what canvases record, and the
 * animated values they hand to their views. Install it before rendering a Canvas; the Vitest
 * plugin (@vipierozan99/solid-native-testing/vitest) skips the package's native setup.
 */

/** One call a recording made: the recorder method (`drawCircle`, `saveGroup`, …) and its props. */
export type RecordedCall = [method: string, ...args: unknown[]];

export interface FakeRecording {
  id: number;
  /** The calls, with animated values as `{ shared: "variable0", value }` at recording time. */
  calls: RecordedCall[];
}

export interface FakeSkia {
  /** Each view's current recording, by the canvas's native id. */
  readonly views: Map<number, FakeRecording>;
  /** Every recording made, oldest first. */
  readonly recordings: FakeRecording[];
  /** Every `applyUpdates` (animated values handed to a view), oldest first. */
  readonly updates: { nativeId: number; recorderId: number; values: unknown[] }[];
  /** The recording last drawn by the only canvas (or the one with `nativeId`). */
  recording(nativeId?: number): FakeRecording;
  /** The animated values last handed to that canvas, in recording order (variable0, …). */
  values(nativeId?: number): unknown[] | undefined;
  /** Removes the fake. */
  uninstall(): void;
}

export function installFakeSkia(): FakeSkia {
  let nextId = 1;
  const views = new Map<number, FakeRecording>();
  const recordings: FakeRecording[] = [];
  const updates: FakeSkia["updates"] = [];

  const snapshot = (value: unknown): unknown => {
    if (value !== null && typeof value === "object") {
      const shared = value as { _isReanimatedSharedValue?: boolean; name?: string; value?: unknown };
      if (shared._isReanimatedSharedValue) return { shared: shared.name, value: shared.value };
      if (Array.isArray(value)) return value.map(snapshot);
      if (Object.getPrototypeOf(value) === Object.prototype) {
        const out: Record<string, unknown> = {};
        for (const key in value) out[key] = snapshot((value as Record<string, unknown>)[key]);
        return out;
      }
    }
    return value;
  };

  const recorder = () => {
    const recording: FakeRecording = { id: nextId++, calls: [] };
    recordings.push(recording);
    const own: Record<string, unknown> = {
      __recording: recording,
      getId: () => recording.id,
      dispose: () => {},
      reset: () => void (recording.calls = []),
    };
    return new Proxy(own, {
      get(target, key) {
        if (typeof key !== "string") return undefined;
        if (key in target) return target[key];
        return (...args: unknown[]) => void recording.calls.push([key, ...args.map(snapshot)]);
      },
    });
  };

  const only = (nativeId?: number) => {
    if (nativeId !== undefined) return nativeId;
    if (views.size !== 1) throw new Error(`FakeSkia: ${views.size} canvases drew; pass the native id.`);
    return [...views.keys()][0]!;
  };

  const globals = globalThis as Record<string, unknown>;
  const previous = { SkiaApi: globals.SkiaApi, SkiaViewApi: globals.SkiaViewApi };
  globals.SkiaApi = { Recorder: recorder };
  globals.SkiaViewApi = {
    setJsiProperty(nativeId: number, name: string, value: unknown) {
      if (name === "recorder") views.set(nativeId, (value as { __recording: FakeRecording }).__recording);
    },
    applyUpdates(nativeId: number, recorderId: number, values: { value: unknown }[]) {
      updates.push({ nativeId, recorderId, values: values.map((v) => v.value) });
    },
    requestRedraw() {},
    makeImageSnapshot() {
      throw new Error("FakeSkia: no snapshots in tests.");
    },
  };

  return {
    views,
    recordings,
    updates,
    recording: (nativeId) => views.get(only(nativeId))!,
    values(nativeId) {
      const id = only(nativeId);
      const recorderId = views.get(id)!.id;
      for (let i = updates.length - 1; i >= 0; i--) {
        if (updates[i]!.nativeId === id && updates[i]!.recorderId === recorderId) return updates[i]!.values;
      }
      return undefined;
    },
    uninstall() {
      globals.SkiaApi = previous.SkiaApi;
      globals.SkiaViewApi = previous.SkiaViewApi;
    },
  };
}
