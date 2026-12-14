#pragma once

#include <SolidCoreSpecJSI.h>

#include <memory>

namespace facebook::react {

/**
 * @vipierozan99/solid-native-core's native side of the UI-thread layer (docs/architecture.md §6):
 * - `createTarget(shadowNode)`: a committed node's handle, which crosses to the UI runtime.
 * - `createApplier(uiRuntimeHolder, dispatcher)`: what the UI runtime's host (src/ui/host.ts)
 *   reaches native through: commits through React Native's AnimationBackend, `on<Event>UI`
 *   events from the UIManager, measure, view commands, and text inputs (core's
 *   SolidTextInputs and SolidEditText, through JNI), deciding their edits before they apply.
 *
 * JS reaches it as `nativeModuleProxy.SolidCore` (src/ui/native.ts); its interface is the codegen
 * spec in specs/NativeSolidCore.ts. The app's autolinking registers it by this header's class
 * (react-native.config.js).
 *
 * Needs the backend: the feature flags `useSharedAnimatedBackend` and (on Android, for direct view
 * writes) `cxxNativeAnimatedEnabled`, which RN 0.89 turns on and RN 0.88 leaves off.
 */
class SolidCoreModule : public NativeSolidCoreCxxSpec<SolidCoreModule> {
 public:
  explicit SolidCoreModule(std::shared_ptr<CallInvoker> jsInvoker);

  jsi::Object createTarget(jsi::Runtime &rt, jsi::Object shadowNode);
  jsi::Object createApplier(jsi::Runtime &rt, jsi::Object uiRuntimeHolder, jsi::Object dispatcher);
};

} // namespace facebook::react
