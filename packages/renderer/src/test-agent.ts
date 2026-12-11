import { OBSERVE } from "solid-js";
import RCTDeviceEventEmitter from "react-native/Libraries/EventEmitter/RCTDeviceEventEmitter";
import { getFabric } from "./binding";
import { commitPending, liveRoots, RAW_TEXT, type HostNode } from "./host";
import { dumpState, getComponentState, getState, installStateAccess, setState, type StateTarget } from "./state-access";

/**
 * The app's side of the end-to-end tests (docs/testing.md, L3). Dev builds install it as
 * `globalThis.__SOLID_NATIVE_TEST__`; the driver (apps/example/e2e/driver) calls it with CDP's
 * `Runtime.evaluate` through the dev server's inspector proxy, and gets `idle()`'s answer back
 * through a binding it adds (`Runtime.addBinding`): Hermes doesn't await promises for
 * `evaluate`.
 *
 * Packages tell it when the app is busy (`addIdleCheck`) and what else a test can read
 * (`addTestProbe`). Both are plain registrations, cheap in release builds, where nothing reads
 * them.
 */

export const TEST_BINDING = "__solidNativeTestEmit";

interface IdleCheck {
  name: string;
  busy: () => boolean;
}

const checks = new Set<IdleCheck>();
/** Inputs that reached JS: touches, gesture state changes, Back. */
let inputs = 0;

/** Counts an input for `idle()`'s `afterInput` (the renderer's events, Back). */
export function noteInput(): void {
  inputs++;
}
const probes = new Map<string, (...args: never[]) => unknown>();

/**
 * Tells the tests' `idle()` that the app isn't idle while `busy()` returns true: an animation
 * running, a screen transition not finished. `name` is what a timeout reports. Returns a
 * function that removes the check.
 */
export function addIdleCheck(name: string, busy: () => boolean): () => void {
  const check = { name, busy };
  checks.add(check);
  return () => checks.delete(check);
}

/**
 * Lets a test call `fn` by `name` (`app.probe(name, ...args)`): to read state (the layout
 * animator's counters) or to drive a recorder (its trace). Arguments and result go as JSON.
 */
export function addTestProbe<A extends unknown[]>(name: string, fn: (...args: A) => unknown): void {
  probes.set(name, fn as (...args: never[]) => unknown);
}

/** What a test sees of a host node. Props are the committed ones, style keys among them. */
export interface TestNode {
  tag: number;
  name: string;
  testID?: string;
  /** Page coordinates and size in dp, from the last committed layout; null before it has one. */
  rect: [x: number, y: number, width: number, height: number] | null;
  props: Record<string, unknown>;
  /** The raw text inside it, joined: a `Text`'s content. */
  text: string;
  /** Solid removed it: an exiting ghost, or a node out of the tree native may still show. */
  removed: boolean;
}

/** What's keeping the app from idle now, by check name; empty when idle. */
function busyNow(): string[] {
  const busy: string[] = [];
  if (commitPending()) busy.push("commit");
  for (const check of checks) {
    try {
      if (check.busy()) busy.push(check.name);
    } catch (error) {
      busy.push(`${check.name} (threw: ${String(error)})`);
    }
  }
  return busy;
}

function emit(message: object): void {
  const send = (globalThis as Record<string, unknown>)[TEST_BINDING] as ((payload: string) => void) | undefined;
  send?.(JSON.stringify(message));
}

const nextFrame: (fn: () => void) => void =
  typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(fn) : (fn) => setTimeout(fn, 16);

function walk(node: HostNode, visit: (node: HostNode) => void): void {
  visit(node);
  for (const child of node.children) walk(child, visit);
}

function rectOf(node: HostNode): TestNode["rect"] {
  if (!node.shadow) return null;
  let rect: TestNode["rect"] = null;
  getFabric().measure(node.shadow, (_x, _y, width, height, pageX, pageY) => {
    rect = [pageX, pageY, width, height];
  });
  return rect;
}

function textOf(node: HostNode): string {
  let text = "";
  walk(node, (n) => {
    if (n.viewName === RAW_TEXT) text += String(n.nativeProps.text ?? "");
  });
  return text;
}

/** Committed props a test can compare: no functions, nothing that doesn't survive JSON. */
function plainProps(node: HostNode): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node.nativeProps)) {
    if (typeof value === "function") continue;
    try {
      out[key] = JSON.parse(JSON.stringify(value));
    } catch {
      out[key] = String(value);
    }
  }
  return out;
}

function describe(node: HostNode): TestNode {
  const testID = node.nativeProps.testID;
  return {
    tag: node.tag,
    name: node.viewName,
    testID: typeof testID === "string" ? testID : undefined,
    rect: rectOf(node),
    props: plainProps(node),
    text: textOf(node),
    removed: node.removed,
  };
}

const api = {
  /** Every host node with this `testID`, in tree order. Views kept for an exit count. */
  queryAll(testID: string): TestNode[] {
    const found: TestNode[] = [];
    for (const root of liveRoots()) {
      walk(root, (node) => {
        if (node.nativeProps.testID === testID) found.push(describe(node));
      });
    }
    return found;
  },
  /** What's keeping the app from idle right now (empty: idle this frame). */
  busy: busyNow,
  /** How many inputs have reached JS: read before sending one, pass it to `idle` as `afterInput`. */
  inputs: () => inputs,
  /**
   * Starts waiting for idle: no check busy, two frames in a row. With `afterInput`, an input
   * must have arrived after that count first: one the driver just sent over adb takes a few
   * frames to reach JS, and the app is idle until it does. Answers through the binding with
   * `{ id, ok: true }`, or `{ id, ok: false, error }` naming what stayed busy after `timeout` ms.
   * Checks named in `ignore` don't count (an animation that repeats forever).
   */
  idle(id: number, timeout: number, afterInput?: number | null, ignore: string[] = []): void {
    const start = performance.now();
    let quiet = 0;
    let busy: string[] = [];
    const tick = () => {
      busy = afterInput != null && inputs <= afterInput ? ["input (not arrived yet)"] : busyNow().filter((name) => !ignore.includes(name));
      quiet = busy.length === 0 ? quiet + 1 : 0;
      if (quiet >= 2) return emit({ id, ok: true });
      if (performance.now() - start > timeout) {
        return emit({ id, ok: false, error: `not idle after ${timeout} ms: ${busy.join(", ") || "(flickering)"}` });
      }
      nextFrame(tick);
    };
    nextFrame(tick);
  },
  /**
   * The signals, memos and stores of the component a view with this `testID` stands for, by name,
   * with their values (./state-access.ts). `null`: the app's top-level state.
   */
  state: (testID: string | null, target: StateTarget = {}) => getComponentState(testID, target),
  /** One value by name (`todos`, `createTodos.todos`), or a path into one (`settings.theme`). */
  get: (testID: string | null, name: string, target: StateTarget = {}) => getState(testID, name, target),
  /** Writes a signal or a store (or a path in one) as its setter would. Refuses a memo. */
  set: (testID: string | null, name: string, value: unknown, target: StateTarget = {}) => setState(testID, name, value, target),
  /** The component's state and the components below it, as text, for a terminal. */
  dump: (testID: string | null = null, target: StateTarget = {}) => dumpState(testID, target),
  /** Calls a probe (`addTestProbe`); throws if none has that name. */
  probe(name: string, ...args: unknown[]): unknown {
    const probe = probes.get(name);
    if (!probe) throw new Error(`No test probe "${name}" (${[...probes.keys()].join(", ") || "none registered"}).`);
    return (probe as (...args: unknown[]) => unknown)(...args);
  },
};

/** A diagnostic as a test reads it (docs/diagnostics.md). */
export interface TestDiagnostic {
  code: string;
  severity: string;
  message: string;
  ownerPath?: string[];
  loc?: string;
}

/** Diagnostics since the app started or the last `take`; the newest 500. */
const diagnostics: TestDiagnostic[] = [];

export function installTestAgent(): void {
  (globalThis as Record<string, unknown>).__SOLID_NATIVE_TEST__ = api;
  // Before the app's modules load: their stores and top-level signals register as they're made.
  installStateAccess();
  // Solid's and Solid Native's dev diagnostics, for tests to check: `probe("diagnostics", "take")`
  // returns them and starts afresh, "peek" leaves them.
  OBSERVE?.diagnostics.subscribe((event) => {
    diagnostics.push({ code: String(event.code), severity: event.severity, message: event.message, ownerPath: event.ownerPath, loc: event.loc });
    if (diagnostics.length > 500) diagnostics.shift();
  });
  addTestProbe("diagnostics", (action: "take" | "peek" = "peek") => (action === "take" ? diagnostics.splice(0) : diagnostics.slice()));
  // Back reaches JS as this event. BackHandler listens to it too, but stops at the first of its
  // listeners that handles it, so the count can't be one of those.
  RCTDeviceEventEmitter.addListener("hardwareBackPress", noteInput);
}

export type TestAgent = typeof api;
