#pragma once

#include <optional>

#include <SolidUISpecJSI.h>

#include <memory>

namespace facebook::react {

/**
 * @vipierozan99/solid-native-animated's native side: layout transitions (LayoutAnimator, a stage
 * of the renderer's mount pipeline), and `progress` for a UI value that drives them. The UI
 * graph's prop updates go through core's module (packages/core/cpp/SolidCoreModule.cpp).
 * JS reaches it as `nativeModuleProxy.SolidUI` (src/native.ts); its interface is the codegen
 * spec in specs/NativeSolidUI.ts.
 */
class SolidUIModule : public NativeSolidUICxxSpec<SolidUIModule> {
 public:
  explicit SolidUIModule(std::shared_ptr<CallInvoker> jsInvoker);

  /** A host object with `progress(id, value)`, for the UI runtime. */
  jsi::Object createProgress(jsi::Runtime &rt);
  /** Makes the runtime's layout transitions animator (a mount pipeline stage). */
  void installTransitions(jsi::Runtime &rt);
  void setTransition(jsi::Runtime &rt, jsi::Object shadowNode, std::optional<jsi::Object> config);
  void setSharedStart(jsi::Runtime &rt, jsi::Object shadowNode, jsi::Object start, std::optional<jsi::Object> source);
  jsi::Object layoutTransitionStats(jsi::Runtime &rt);
  void setLayoutTrace(jsi::Runtime &rt, bool enabled);
  jsi::Array takeLayoutTrace(jsi::Runtime &rt);
};

} // namespace facebook::react
