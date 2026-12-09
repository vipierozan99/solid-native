/**
 * Codegen spec for @vipierozan99/solid-native-core's C++ module, SolidCore (cpp/SolidCoreModule.h).
 * Read only by React Native's codegen (in core's Android build: android/build.gradle);
 * src/ui/native.ts reaches the module through `nativeModuleProxy`.
 */
import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";

export interface Spec extends TurboModule {
  /** A handle for a committed node (its ShadowNode), which the UI runtime reaches it through. */
  createTarget(shadowNode: Object): Object;
  /**
   * What the UI runtime's host reaches native through (src/ui/host.ts, `UIApplier`), given
   * worklets' UI runtime holder (`getUIRuntimeHolder()`) and the worklet native runs when
   * events arrive (serialized: `createSerializable`).
   */
  createApplier(uiRuntimeHolder: Object, dispatcher: Object): Object;
}

export default TurboModuleRegistry.getEnforcing<Spec>("SolidCore");
