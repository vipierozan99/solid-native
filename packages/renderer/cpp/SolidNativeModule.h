#pragma once

#include <ReactCommon/TurboModule.h>

#include <memory>
#include <optional>

namespace facebook::react {

/**
 * The renderer's native side (docs/architecture.md, Layer 3). JS reaches it as
 * `nativeModuleProxy.SolidNative` (packages/renderer/src/binding.ts).
 *
 *   setRenderingCallback(callback)
 *     The function rendering updates call: the renderer's commit. Set once per runtime.
 *   scheduleRenderingUpdate(surfaceId)
 *     Calls the rendering callback in the current task's "update the rendering" step: after
 *     the task and its microtasks, before Fabric mounts what the task committed. So each
 *     task commits at most once (architecture §9.2). Returns false, scheduling nothing, if
 *     the runtime can't defer it (no scheduler, or RN's legacy scheduler, which runs
 *     rendering updates immediately); the caller then falls back to a microtask.
 */
class SolidNativeModule : public TurboModule {
 public:
  static constexpr const char *kModuleName = "SolidNative";
  explicit SolidNativeModule(std::shared_ptr<CallInvoker> jsInvoker);

  /** Owned here, not by queued updates, so none of them outlives the module with a JS value. */
  std::shared_ptr<std::optional<jsi::Function>> renderingCallback =
      std::make_shared<std::optional<jsi::Function>>();
};

} // namespace facebook::react
