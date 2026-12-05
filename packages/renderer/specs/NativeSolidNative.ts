/**
 * Codegen spec for the renderer's C++ module, SolidNative (cpp/SolidNativeModule.h).
 *
 * Read only by React Native's codegen, which generates the C++ base class the module
 * implements. Nothing imports this file at runtime: the renderer reaches the module through
 * `nativeModuleProxy` (src/binding.ts), so the bundle stays free of React Native's JS.
 * Keep it in step with `SolidNativeModule` in src/binding.ts.
 */
import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";

export interface Spec extends TurboModule {
  /** The function rendering updates call; set once per runtime. */
  setRenderingCallback(callback: () => void): void;
  /**
   * Calls the rendering callback in this task's "update the rendering" step, after its
   * microtasks and before Fabric mounts. False if it can't, so the caller must fall back.
   */
  scheduleRenderingUpdate(surfaceId: number): boolean;
}

export default TurboModuleRegistry.getEnforcing<Spec>("SolidNative");
