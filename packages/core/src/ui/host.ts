/**
 * The UI-thread layer's side on the UI runtime (docs/architecture.md §6): `globalThis.__solidUI`,
 * installed by {@link installUIHost}. It keeps each node's `on<Event>UI` handlers and native
 * handle (its target), runs them when native delivers events, answers text inputs' edits before
 * they apply (`__solidDecide`), and reaches native through the applier: commits, measure, view
 * commands, text writes. Other packages extend it (@vipierozan99/solid-native-animated's value
 * graph): ops it doesn't know go to them, and a node that leaves goes to them too.
 *
 * Defined inside one worklet, so the whole host is copied to the UI runtime in one piece.
 */

/** What the UI thread hands native: a node and the props to apply to it, one per node. */
export type UIUpdate = [target: object, props: Record<string, unknown>];

/** What `measure` returns: `x`, `y` relative to the parent, `pageX`, `pageY` to the surface. */
export interface MeasuredLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  pageX: number;
  pageY: number;
}

/** A UI-thread event handler: the native payload, and which node's handler it is. */
export type UIEventHandler = (payload: unknown, info: { tag: number; target: number }) => void;

/** An event for a listened-to node: `target` is the view it hit (for touches, maybe a descendant). */
export interface UIEventRecord {
  tag: number;
  target: number;
  type: string;
  payload: unknown;
}

/** An edit to decide before it applies (core's Android SolidEditText). */
export interface DecideRequest {
  tag: number;
  prev: unknown;
  next: unknown;
  edit: unknown;
  source: string;
}

/** Native's side, on the UI runtime (cpp/SolidCoreModule.cpp, Applier). */
export interface UIApplier {
  /**
   * Applies updates now, in one shadow-tree commit that's mounted at once, layout props or not
   * (docs/animated.md: Android's bookkeeping for direct view writes cost more than the commit).
   * Called on the UI runtime, which may be running on the JS thread (inside `runOnUISync`).
   */
  apply(updates: UIUpdate[]): void;
  /**
   * Empties the backend's registry for these surfaces (it keeps every node it has seen, alive or
   * not), then commits `updates`, the live bindings' current props, to put theirs back.
   */
  collect(surfaces: number[], updates: UIUpdate[]): void;
  /**
   * Starts (or updates) delivering a node's events of one type (`topScroll`, ...) to the
   * host's `dispatchNative`; with `consume`, they don't go on to JS.
   */
  listen(target: object, type: string, consume: boolean): void;
  unlisten(target: object, type: string): void;
  /** The next event native queued for `dispatchNative`, or undefined. */
  takeEvent(): UIEventRecord | undefined;
  /** An edit to decide before it applies (core's Android SolidEditText), or undefined. */
  takeDecide?(): DecideRequest | undefined;
  /** The decision on it: `{ text, start, end }`, or null to apply it as is. */
  setDecision?(decision: { text: string; start: number; end: number } | null): void;
  /**
   * Sets a text input's text (null: keeps it) and selection from the UI thread, on the main
   * thread now (core's SolidTextInputs), or with `deferred` at the front of the main queue,
   * after the keystroke whose change event is running. Refused if the user typed since
   * `eventCount`. 1: applied (or posted), 0: refused, -1: no such input. Without core's
   * Android library, sent as the `setTextAndSelection` command for the next mount: 1.
   * `endComposing` ends the keyboard's word in progress first.
   */
  writeText(target: object, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean): number;
  /** `[start, end]` of a text input's composing word (the keyboard's word in progress), or null. */
  composing(target: object): [number, number] | null;
  /** Whether a write to the text input is posted or running: its selection events are the write's. */
  textBusy(target: object): boolean;
  /** Whether text inputs run their controller before an edit applies (core's Android SolidEditText). */
  readonly editsOwned?: boolean;
  /**
   * 1: the text input decides its edits (core's SolidEditText); 0: it's React Native's own, so
   * core's package isn't first in the app's packages; -1: unknown (not mounted, or not Android).
   */
  inputKind?(target: object): number;
  /**
   * Lays the node out again at the next frame, before it's drawn: for a node whose size comes
   * from native content (a growing text input) that changed outside a commit.
   */
  relayout(target: object): void;
  /**
   * A node's layout in its surface's current tree, as RN's `measure` reports it, or null when
   * it isn't mounted. Synchronous, on the UI runtime.
   */
  measure(target: object): MeasuredLayout | null;
  /** Sends a view command (`scrollTo`, ...) from the UI thread, for the next frame. */
  command(target: object, name: string, args: unknown[]): void;
}

/** One change from JS for the host, delivered after the commit it belongs with. */
export type UIHostOp =
  /**
   * A node's UI-thread handler for an event type, or null to remove it. A node may have several
   * per type, by `key` (its `on<Event>UI` prop, and helpers such as `createScrollOffset`).
   */
  | [op: "listen", tag: number, target: object, type: string, handler: UIEventHandler | null, consume: boolean, key: string]
  /** The node left: its handlers go, and every extension forgets it. */
  | [op: "unbind", tag: number];

/** A package's part of the UI thread (animated's value graph), registered on the host. */
export interface UIExtension {
  /** Takes one of JS's ops the host doesn't know; true if it was this extension's. */
  receive(op: readonly unknown[]): boolean;
  /** After a batch of JS's ops: flush what they changed. */
  received(): void;
  /** Node `tag` left. */
  unbind(tag: number): void;
}

export interface UIHost {
  readonly inUI: true;
  /** Registers an extension, by name: a second one with the same name replaces it (a reload). */
  extend(name: string, extension: UIExtension): void;
  /** Applies JS's ops (the host's, then each extension's), then lets the extensions flush. */
  receive(ops: readonly (readonly unknown[])[]): void;
  /** Runs a node's handlers for an event. */
  dispatch(event: UIEventRecord): void;
  /** Runs the handlers of the events native queued, and decides an edit if one waits; native calls it. */
  dispatchNative(): void;
  /** `UIApplier.apply`, for extensions. */
  apply(updates: UIUpdate[]): void;
  /** `UIApplier.collect`, for extensions. */
  collect(surfaces: number[], updates: UIUpdate[]): void;
  /** `UIApplier.writeText` for node `tag` (a text input with UI event handlers); -1 if it has none. */
  writeText(tag: number, eventCount: number, text: string | null, start: number, end: number, endComposing: boolean, deferred: boolean): number;
  /** `UIApplier.composing` for node `tag`. */
  composing(tag: number): [number, number] | null;
  /** `UIApplier.textBusy` for node `tag`. */
  textBusy(tag: number): boolean;
  /** `UIApplier.editsOwned`. */
  editsOwned(): boolean;
  /** `UIApplier.inputKind` for node `tag`. */
  inputKind(tag: number): number;
  /** Lays out node `tag` (one with UI event handlers) again at the next frame; see `UIApplier.relayout`. */
  relayout(tag: number): void;
  /** `UIApplier.measure`, for worklets (`measure(ref)`). */
  measure(target: object): MeasuredLayout | null;
  /** `UIApplier.command`, for worklets (`scrollTo(ref, ...)`). */
  command(target: object, name: string, args: unknown[]): void;
  /** Nodes with UI-thread handlers, for tests and leak checks. */
  readonly size: { listening: number };
}

export function installUIHost(applier: UIApplier): void {
  "worklet";
  // UI-thread event handlers, per node and event type, and the node's target.
  const handlers = new Map<
    number,
    { target: object; byType: Map<string, { consume: boolean; byKey: Map<string, UIEventHandler> }> }
  >();
  // Kept over a reload of the host: an extension installed before it stays registered.
  const previous = (globalThis as { __solidUI?: { extensions?: Map<string, UIExtension> } }).__solidUI;
  const extensions: Map<string, UIExtension> = previous?.extensions ?? new Map();

  function listen(tag: number, target: object, type: string, handler: UIEventHandler | null, consume: boolean, key: string): void {
    let entry = handlers.get(tag);
    if (handler) {
      if (!entry) handlers.set(tag, (entry = { target, byType: new Map() }));
      let forType = entry.byType.get(type);
      if (!forType) entry.byType.set(type, (forType = { consume: !consume, byKey: new Map() }));
      if (forType.consume !== consume) applier.listen(target, type, consume);
      forType.consume = consume;
      forType.byKey.set(key, handler);
      return;
    }
    const forType = entry?.byType.get(type);
    if (!entry || !forType || !forType.byKey.delete(key)) return;
    if (forType.byKey.size > 0) return;
    entry.byType.delete(type);
    applier.unlisten(entry.target, type);
    if (entry.byType.size === 0) handlers.delete(tag);
  }

  function unbind(tag: number): void {
    const listening = handlers.get(tag);
    if (listening) {
      for (const type of listening.byType.keys()) applier.unlisten(listening.target, type);
      handlers.delete(tag);
    }
    for (const extension of extensions.values()) extension.unbind(tag);
  }

  function receive(ops: readonly (readonly unknown[])[]): void {
    for (const op of ops) {
      if (op[0] === "listen") {
        const [, tag, target, type, handler, consume, key] = op as Extract<UIHostOp, [op: "listen", ...unknown[]]>;
        listen(tag, target, type, handler, consume, key);
      } else if (op[0] === "unbind") {
        unbind(op[1] as number);
      } else {
        for (const extension of extensions.values()) if (extension.receive(op)) break;
      }
    }
    for (const extension of extensions.values()) extension.received();
  }

  function dispatch(event: UIEventRecord): void {
    const forType = handlers.get(event.tag)?.byType.get(event.type);
    if (!forType) return;
    for (const handler of forType.byKey.values()) handler(event.payload, { tag: event.tag, target: event.target });
  }

  function dispatchNative(): void {
    for (let event = applier.takeEvent(); event !== undefined; event = applier.takeEvent()) dispatch(event);
    // An edit before it's applied: the input's controller decides (core's __solidDecide).
    const request = applier.takeDecide?.();
    if (request !== undefined) {
      const decide = (globalThis as unknown as { __solidDecide?: (...args: unknown[]) => { text: string; start: number; end: number } | null }).__solidDecide;
      applier.setDecision?.(decide ? decide(request.tag, request.prev, request.next, request.edit, request.source) : null);
    }
  }

  function targetOf(tag: number): object | undefined {
    return handlers.get(tag)?.target;
  }

  const host: UIHost & { extensions: Map<string, UIExtension> } = {
    inUI: true,
    extensions,
    extend(name, extension) {
      extensions.set(name, extension);
    },
    receive,
    dispatch,
    // Native runs it on the UI runtime when events arrive; a handler's sets flush when the
    // runtime drains its microtasks, right after.
    dispatchNative,
    apply: (updates) => applier.apply(updates),
    collect: (surfaces, updates) => applier.collect(surfaces, updates),
    writeText(tag, eventCount, text, start, end, endComposing, deferred) {
      const target = targetOf(tag);
      return target ? applier.writeText(target, eventCount, text, start, end, endComposing, deferred) : -1;
    },
    composing(tag) {
      const target = targetOf(tag);
      return target ? applier.composing(target) : null;
    },
    textBusy(tag) {
      const target = targetOf(tag);
      return target ? applier.textBusy(target) : false;
    },
    editsOwned: () => applier.editsOwned === true,
    inputKind(tag) {
      const target = targetOf(tag);
      return target && applier.inputKind ? applier.inputKind(target) : -1;
    },
    relayout(tag) {
      const target = targetOf(tag);
      if (target) applier.relayout(target);
    },
    measure: (target) => applier.measure(target),
    command: (target, name, args) => applier.command(target, name, args),
    get size() {
      return { listening: handlers.size };
    },
  };
  (globalThis as { __solidUI?: UIHost }).__solidUI = host;
}
