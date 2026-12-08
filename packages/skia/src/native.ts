import { getEnforcing } from "react-native/Libraries/TurboModule/TurboModuleRegistry";
import { registerSkiaWorkletSerialization } from "@shopify/react-native-skia/lib/module/skia/SkiaWorkletSerialization";

/**
 * Installs Skia's JSI API (`globalThis.SkiaApi`, `SkiaViewApi`), as react-native-skia's own
 * NativeSetup does, through its TurboModule. Ours because NativeSetup reaches it through the
 * `react-native` index. Tests replace this module with nothing, and install a fake
 * (@vipierozan99/solid-native-skia/testing).
 */
if ((globalThis as { SkiaApi?: unknown }).SkiaApi == null) {
  const module = getEnforcing<{ install(): boolean }>("RNSkiaModule");
  const result = module.install();
  if (result !== true) throw new Error(`@vipierozan99/solid-native-skia: Skia's native module failed to install its JSI bindings: ${result}`);
  // Skia objects are native state on plain JS objects: this lets worklets move them between
  // runtimes (a UI memo returning a path).
  registerSkiaWorkletSerialization();
}
