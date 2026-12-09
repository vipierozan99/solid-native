/**
 * The UI-thread layer's bridge in the app: the worklets UI runtime, and core's C++ module
 * (cpp/SolidCoreModule.cpp) that makes targets and the applier. Set up on first use.
 */
import { createSerializable, getUIRuntimeHolder, isWorkletFunction, runOnUIAsync, runOnUISync } from "react-native-worklets";
import type { HostNode } from "@vipierozan99/solid-native-renderer";
import { installUIHost, type UIApplier, type UIHost } from "./host";
import { setUILayerBridge, type UILayerBridge } from "./layer";

/** Core's C++ module. */
interface UILayerModule {
  /** A native handle for a committed node; it crosses to the UI runtime by reference. */
  createTarget(shadowNode: object): object;
  /** The object the host reaches native through. */
  createApplier(uiRuntimeHolder: object, dispatcher: object): UIApplier;
}

let module: UILayerModule | undefined;
let applier: UIApplier | undefined;

/** Sets the layer up (once): the applier, and the host on the UI runtime. Returns the applier. */
export function ensureUILayer(): UIApplier {
  if (applier) return applier;
  const proxy = (globalThis as { nativeModuleProxy?: Record<string, unknown> }).nativeModuleProxy;
  module = proxy?.SolidCore as UILayerModule | undefined;
  if (!module) throw new Error("@vipierozan99/solid-native-core: its native module (SolidCore) isn't linked: rebuild the app.");
  // What native runs on the UI runtime when events arrive. Serialized, it's bound to no runtime:
  // native can hold it across reloads.
  const dispatcher = createSerializable(() => {
    "worklet";
    (globalThis as unknown as { __solidUI: UIHost }).__solidUI.dispatchNative();
  });
  const made = module.createApplier(getUIRuntimeHolder(), dispatcher);
  runOnUISync(() => {
    "worklet";
    installUIHost(made);
  });
  applier = made;
  return made;
}

const targets = new WeakMap<HostNode, object>();

const nativeBridge: UILayerBridge = {
  deliver(ops) {
    ensureUILayer();
    runOnUISync((received: readonly (readonly unknown[])[]) => {
      "worklet";
      (globalThis as unknown as { __solidUI: UIHost }).__solidUI.receive(received);
    }, ops);
  },
  runSync(fn, args) {
    ensureUILayer();
    return runOnUISync(fn, ...args);
  },
  runAsync(fn, args) {
    ensureUILayer();
    return runOnUIAsync(fn, ...args);
  },
  target(node) {
    ensureUILayer();
    let target = targets.get(node);
    if (!target) targets.set(node, (target = module!.createTarget(node.shadow!)));
    return target;
  },
  isWorklet: (fn) => isWorkletFunction(fn),
};

setUILayerBridge(nativeBridge);
