/**
 * Codegen spec for @vipierozan99/solid-native-animated's C++ module, SolidUI (cpp/SolidUIModule.h). Read
 * only by React Native's codegen; src/native.ts reaches the module through
 * `nativeModuleProxy`, so the bundle stays free of React Native's JS.
 */
import type { TurboModule } from "react-native";
import type { EventEmitter } from "react-native/Libraries/Types/CodegenTypes";
import { TurboModuleRegistry } from "react-native";

export interface Spec extends TurboModule {
  /** A handle for a committed node (its ShadowNode), which the UI runtime updates it through. */
  createTarget(shadowNode: Object): Object;
  /**
   * The object the UI graph applies updates through (`apply(updates, commit)`) and listens to
   * events through, given worklets' UI runtime holder (`getUIRuntimeHolder()`) and the worklet
   * native runs there when events arrive, serialized (`createSerializable`).
   */
  createApplier(uiRuntimeHolder: Object, dispatcher: Object): Object;
  /**
   * Layout transitions (cpp/LayoutAnimator.cpp, docs/transitions.md): makes the runtime's
   * animator, a stage of the renderer's mount pipeline.
   */
  installTransitions(): void;
  /**
   * A node's layout transition config (src/transitions.ts, `LayoutTransitionConfig`), or null
   * for none: kept by the node's ShadowNodeFamily, so it holds for every clone and while the node
   * lives. Called before the commit it's for.
   */
  setTransition(shadowNode: Object, config: Object | null): void;
  /**
   * A shared transition's start for a node: `{x, y, width, height, config}`, page coordinates.
   * Taken once, by the node's next Insert (or the next mount, if it's mounted).
   */
  /** `source`: the counterpart it flies from (its props are where a morph starts), if mounted or just removed. */
  setSharedStart(shadowNode: Object, start: Object, source: Object | null): void;
  /** Counters, for tests and benchmarks. */
  layoutTransitionStats(): Object;
  /**
   * Starts (true) or stops recording the layout animator's and the mount pipeline's trace, for
   * the end-to-end tests (docs/testing.md). Stopping drops what wasn't taken.
   */
  setLayoutTrace(enabled: boolean): void;
  /**
   * The trace since the last call, oldest first: flights' `start`, `frame` and `end`, and the
   * overlay's children when they change (`overlay`).
   */
  takeLayoutTrace(): Array<Object>;
  /**
   * A shared transition started by `setSharedStart` ended, with the view's tag: it landed, or
   * its view was deleted. JS shows the view it flew from again (it hides it for the flight).
   */
  readonly onSharedEnd: EventEmitter<number>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("SolidUI");
