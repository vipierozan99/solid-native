import {
  createSerializable,
  getUIRuntimeHolder,
  isWorkletFunction,
  registerCustomSerializable,
  runOnUIAsync,
  runOnUISync,
  scheduleOnRN,
  setSerializableMapping,
} from "react-native-worklets";
import { addIdleCheck, addTestProbe, type HostNode } from "@vipierozan99/solid-native-renderer";
import { receiveFromUI, setUIBridge, type UIBridge } from "./core";
import { installUIGraph, type UIApplier, type UIOp, type UIRefData } from "./graph";
// Registers the `layout`, `entering`, `exiting` and `sharedTransitionTag` prop handlers when the
// app imports the package. Here, not in index.ts: Babel's lazy imports merge a side-effect import
// there with index's re-exports from the module, and a screen can set the props without using
// any of those exports, so the module never loaded and the props did nothing.
import "./transitions";

/**
 * The app's UI bridge: the graph runs on the worklets UI runtime, and the SolidUI C++ module
 * (cpp/SolidUIModule.cpp) hands its updates to RN's AnimationBackend.
 */
interface SolidUIModule {
  /** A native handle for a committed node; it crosses to the UI runtime by reference. */
  createTarget(shadowNode: object): object;
  /** The object the graph applies updates and listens to events through. */
  createApplier(uiRuntimeHolder: object, dispatcher: object): UIApplier;
  installTransitions(): void;
  setTransition(shadowNode: object, config: object | null): void;
  setSharedStart(shadowNode: object, start: object, source: object | null): void;
  /** A TurboModule event emitter: subscribes `listener` to shared transitions' ends (a view's tag). */
  onSharedEnd(listener: (tag: number) => void): { remove(): void };
  /** The mount pipeline's and LayoutAnimator's counters; `animating` is the animations running. */
  layoutTransitionStats(): Record<string, number>;
  setLayoutTrace(enabled: boolean): void;
  takeLayoutTrace(): object[];
}

/**
 * A UI value's JS handle is a function, which worklets would copy as a call back to JS. Each
 * handle is mapped to one of these instead, which the custom serializable below turns into
 * the graph's reader on the UI runtime.
 */
class UIRef {
  readonly __solidUIRef = true;
  constructor(readonly data: UIRefData) {}
}

let ready = false;

function setUp(): void {
  if (ready) return;
  const proxy = (globalThis as { nativeModuleProxy?: Record<string, unknown> }).nativeModuleProxy;
  const module = proxy?.SolidUI as SolidUIModule | undefined;
  if (!module) throw new Error("@vipierozan99/solid-native-animated: the SolidUI native module isn't linked.");
  // What native runs on the UI runtime when events arrive. Serialized, it's bound to no runtime:
  // native can hold it across reloads.
  const dispatcher = createSerializable(() => {
    "worklet";
    (globalThis as unknown as { __solidUI: { dispatchNative(): void } }).__solidUI.dispatchNative();
  });
  const applier = module.createApplier(getUIRuntimeHolder(), dispatcher);
  runOnUISync(() => {
    "worklet";
    installUIGraph(applier, {
      notify(values) {
        "worklet";
        scheduleOnRN(receiveFromUI, values);
      },
      requestFrame(callback) {
        "worklet";
        requestAnimationFrame(callback);
      },
    });
  });
  registerCustomSerializable({
    name: "SolidUIRef",
    determine: (value: object): value is UIRef => {
      "worklet";
      return (value as { __solidUIRef?: boolean }).__solidUIRef === true;
    },
    pack: (value: UIRef) => {
      "worklet";
      return value.data;
    },
    unpack: (data: UIRefData) => {
      "worklet";
      return (globalThis as unknown as { __solidUI: { reader(data: UIRefData): unknown } }).__solidUI.reader(data) as never;
    },
  });
  targetModule = module;
  ready = true;
}

let targetModule: SolidUIModule;
const targets = new WeakMap<HostNode, object>();

const nativeBridge: UIBridge = {
  register(handle, data) {
    setUp();
    setSerializableMapping(handle, new UIRef(data));
  },
  deliver(ops: UIOp[]) {
    setUp();
    runOnUISync((received: UIOp[]) => {
      "worklet";
      (globalThis as unknown as { __solidUI: { receive(ops: UIOp[]): void } }).__solidUI.receive(received);
    }, ops);
  },
  runSync(fn, args) {
    setUp();
    return runOnUISync(fn, ...args);
  },
  runAsync(fn, args) {
    setUp();
    return runOnUIAsync(fn, ...args);
  },
  target(node) {
    setUp();
    let target = targets.get(node);
    if (!target) targets.set(node, (target = targetModule.createTarget(node.shadow!)));
    return target;
  },
  // Worklets run on the UI runtime with handles already swapped for readers, so JS-side
  // handles only ever run on the JS thread.
  uiGraph: () => undefined,
  onUIThread: () => false,
  installTransitions() {
    setUp();
    targetModule.installTransitions();
  },
  setTransition(_node, shadow, config) {
    setUp();
    targetModule.setTransition(shadow, config);
  },
  setSharedStart(_node, shadow, start, source) {
    setUp();
    targetModule.setSharedStart(shadow, start, source?.shadow ?? null);
  },
  onSharedEnd(listener) {
    setUp();
    targetModule.onSharedEnd(listener);
  },
  isWorklet: (fn) => isWorkletFunction(fn),
};

setUIBridge(nativeBridge);

// The end-to-end tests' idle() (docs/testing.md): busy while a UI value animates or a layout
// transition runs (shared flights waiting for their screen, and reflows, included). Nothing to
// wait for before the graph is set up.
addIdleCheck("animations", () => {
  if (!ready) return false;
  return runOnUISync(() => {
    "worklet";
    return (globalThis as unknown as { __solidUI: { size: { animating: number } } }).__solidUI.size.animating > 0;
  });
});
addIdleCheck("layout transitions", () => {
  if (!ready) return false;
  const stats = targetModule.layoutTransitionStats();
  return (stats.animating ?? 0) + (stats.reflowing ?? 0) > 0;
});
addTestProbe("layoutTransitions", () => (ready ? targetModule.layoutTransitionStats() : null));
// The animator's and the pipeline's trace: "start" records (anew), "take" returns what's been
// recorded since the last take, "stop" stops.
addTestProbe("layoutTrace", (action: "start" | "take" | "stop") => {
  setUp();
  if (action === "take") return targetModule.takeLayoutTrace();
  targetModule.setLayoutTrace(action === "start");
  return null;
});
