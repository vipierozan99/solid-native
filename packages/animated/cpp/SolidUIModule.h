#pragma once

#include <optional>

#include <SolidUISpecJSI.h>

#include <memory>

namespace facebook::react {

/**
 * @vipierozan99/solid-native-animated's native side: hands the UI graph's prop updates to React Native's
 * AnimationBackend (react/renderer/animationbackend), which writes non-layout props straight
 * to views, commits layout props to the shadow tree, and keeps the values over JS commits.
 * JS reaches it as `nativeModuleProxy.SolidUI` (src/native.ts); its interface is the codegen
 * spec in specs/NativeSolidUI.ts.
 *
 * Needs the backend, which RN 0.88 only creates with the feature flags
 * `useSharedAnimatedBackend` and (on Android, for direct view writes) `cxxNativeAnimatedEnabled`.
 */
class SolidUIModule : public NativeSolidUICxxSpec<SolidUIModule> {
 public:
  explicit SolidUIModule(std::shared_ptr<CallInvoker> jsInvoker);

  jsi::Object createTarget(jsi::Runtime &rt, jsi::Object shadowNode);
  jsi::Object createApplier(jsi::Runtime &rt, jsi::Object uiRuntimeHolder, jsi::Object dispatcher);
  /** Makes the runtime's layout transitions animator (a mount pipeline stage). */
  void installTransitions(jsi::Runtime &rt);
  void setTransition(jsi::Runtime &rt, jsi::Object shadowNode, std::optional<jsi::Object> config);
  void setSharedStart(jsi::Runtime &rt, jsi::Object shadowNode, jsi::Object start, std::optional<jsi::Object> source);
  jsi::Object layoutTransitionStats(jsi::Runtime &rt);
  void setLayoutTrace(jsi::Runtime &rt, bool enabled);
  jsi::Array takeLayoutTrace(jsi::Runtime &rt);
};

} // namespace facebook::react
