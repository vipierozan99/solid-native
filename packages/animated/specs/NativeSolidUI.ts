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
   * Layout transitions (cpp/LayoutAnimator.cpp, docs/transitions.md): animates the frame
   * changes of the view with this tag with `config` (`{ type: "timing" | "spring", duration,
   * delay, easing, mass, stiffness, damping, ..., mode }`) from its next commit on.
   */
  setLayoutTransition(tag: number, config: Object): void;
  clearLayoutTransition(tag: number): void;
  /** A shared transition: the view's next Insert animates from `rect` (page coordinates, as `measure` gives them). */
  setSharedTransitionStart(tag: number, rect: Object, config: Object): void;
  /**
   * The surface's overlay view (the renderer's last root child): views that move across parents,
   * and shared transitions, fly inside it so they draw above everything (LayoutAnimator::liftPass).
   */
  setTransitionOverlay(surfaceId: number, tag: number): void;
  /** Counters, for tests and benchmarks. */
  layoutTransitionStats(): Object;
}

export default TurboModuleRegistry.getEnforcing<Spec>("SolidUI");
