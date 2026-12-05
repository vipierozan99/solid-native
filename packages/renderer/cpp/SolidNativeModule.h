#pragma once

#include <SolidNativeSpecJSI.h>

#include <memory>
#include <optional>

namespace facebook::react {

/**
 * The renderer's native side (docs/architecture.md, Layer 3). JS reaches it as
 * `nativeModuleProxy.SolidNative` (packages/renderer/src/binding.ts). Its interface is the
 * codegen spec in specs/NativeSolidNative.ts; codegen generates the base class.
 *
 *   setRenderingCallback(callback)
 *     The function rendering updates call: the renderer's commit. Set once per runtime. Also
 *     registers a commit hook that re-lays out a surface on the first JS commit after its size
 *     changed (SolidNativeModule.cpp, ConstraintsHook).
 *   scheduleRenderingUpdate(surfaceId)
 *     Calls the rendering callback in the current task's "update the rendering" step: after
 *     the task and its microtasks, before Fabric mounts what the task committed. So each
 *     task commits at most once (architecture §9.2). Returns false, scheduling nothing, if
 *     the runtime can't defer it (no scheduler, or RN's legacy scheduler, which runs
 *     rendering updates immediately); the caller then falls back to a microtask.
 *
 * Apps don't register it themselves: React Native's autolinking does
 * (react-native.config.js on Android, SolidNative.podspec and codegen's modulesProvider on iOS).
 */
class SolidNativeModule : public NativeSolidNativeCxxSpec<SolidNativeModule> {
 public:
  explicit SolidNativeModule(std::shared_ptr<CallInvoker> jsInvoker);

  void setRenderingCallback(jsi::Runtime &rt, jsi::Function callback);
  bool scheduleRenderingUpdate(jsi::Runtime &rt, double surfaceId);

 private:
  /** Owned here, not by queued updates, so none of them outlives the module with a JS value. */
  std::shared_ptr<std::optional<jsi::Function>> renderingCallback_ =
      std::make_shared<std::optional<jsi::Function>>();
};

} // namespace facebook::react
