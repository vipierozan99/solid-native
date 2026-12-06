/**
 * Codegen spec for @solid-native/animated's C++ module, SolidUI (cpp/SolidUIModule.h). Read
 * only by React Native's codegen; src/native.ts reaches the module through
 * `nativeModuleProxy`, so the bundle stays free of React Native's JS.
 */
import type { TurboModule } from "react-native";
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
   * animator, a stage of the renderer's mount pipeline. Config travels in the commit, as the
   * views' `solidLayoutTransition` and `solidSharedFrom` props, so this takes none.
   */
  installTransitions(): void;
  /** Counters, for tests and benchmarks. */
  layoutTransitionStats(): Object;
}

export default TurboModuleRegistry.getEnforcing<Spec>("SolidUI");
