#include "SolidNativeModule.h"

#include <glog/logging.h>
#include <react/renderer/runtimescheduler/RuntimeScheduler.h>
#include <react/renderer/runtimescheduler/RuntimeSchedulerBinding.h>

namespace facebook::react {

SolidNativeModule::SolidNativeModule(std::shared_ptr<CallInvoker> jsInvoker)
    : NativeSolidNativeCxxSpec(std::move(jsInvoker)) {}

void SolidNativeModule::setRenderingCallback(jsi::Runtime & /*rt*/, jsi::Function callback) {
  *renderingCallback_ = std::move(callback);
}

bool SolidNativeModule::scheduleRenderingUpdate(jsi::Runtime &rt, double surfaceId) {
  auto binding = RuntimeSchedulerBinding::getBinding(rt);
  if (!binding || !renderingCallback_->has_value()) {
    return false;
  }
  std::weak_ptr<std::optional<jsi::Function>> weakCallback = renderingCallback_;

  // RN's legacy scheduler runs a rendering update as soon as it's scheduled. Detect that and
  // do nothing then, rather than commit in the middle of the caller's flush.
  auto scheduling = std::make_shared<bool>(true);
  auto ranEarly = std::make_shared<bool>(false);
  binding->getRuntimeScheduler()->scheduleRenderingUpdate(
      static_cast<SurfaceId>(surfaceId), [&rt, weakCallback, scheduling, ranEarly]() {
        if (*scheduling) {
          *ranEarly = true;
          return;
        }
        auto callback = weakCallback.lock();
        if (!callback || !callback->has_value()) {
          return;
        }
        // Rendering updates run outside the task's error handling, and an exception here
        // would skip the updates queued after this one, Fabric's mount among them. The JS
        // callback reports its own errors (host.ts); this guards against one escaping anyway.
        try {
          (*callback)->call(rt);
        } catch (const std::exception &error) {
          LOG(ERROR) << "SolidNative: rendering update threw: " << error.what();
        }
      });
  *scheduling = false;
  return !*ranEarly;
}

} // namespace facebook::react
