#include "SolidNativeModule.h"

#include <glog/logging.h>
#include <react/renderer/runtimescheduler/RuntimeScheduler.h>
#include <react/renderer/runtimescheduler/RuntimeSchedulerBinding.h>

namespace facebook::react {

namespace {

SolidNativeModule &self(TurboModule &module) {
  return static_cast<SolidNativeModule &>(module);
}

jsi::Value setRenderingCallback(jsi::Runtime &rt, TurboModule &module, const jsi::Value *args, size_t count) {
  if (count < 1 || !args[0].isObject() || !args[0].getObject(rt).isFunction(rt)) {
    throw jsi::JSError(rt, "setRenderingCallback(callback): callback must be a function");
  }
  *self(module).renderingCallback = args[0].getObject(rt).getFunction(rt);
  return jsi::Value::undefined();
}

jsi::Value scheduleRenderingUpdate(jsi::Runtime &rt, TurboModule &module, const jsi::Value *args, size_t count) {
  auto binding = RuntimeSchedulerBinding::getBinding(rt);
  if (!binding || !self(module).renderingCallback->has_value()) {
    return false;
  }
  auto surfaceId = static_cast<SurfaceId>(count > 0 && args[0].isNumber() ? args[0].asNumber() : -1);
  std::weak_ptr<std::optional<jsi::Function>> weakCallback = self(module).renderingCallback;

  // RN's legacy scheduler runs a rendering update as soon as it's scheduled. Detect that and
  // do nothing then, rather than commit in the middle of the caller's flush.
  auto scheduling = std::make_shared<bool>(true);
  auto ranEarly = std::make_shared<bool>(false);
  binding->getRuntimeScheduler()->scheduleRenderingUpdate(
      surfaceId, [&rt, weakCallback, scheduling, ranEarly]() {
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

} // namespace

SolidNativeModule::SolidNativeModule(std::shared_ptr<CallInvoker> jsInvoker)
    : TurboModule(kModuleName, std::move(jsInvoker)) {
  methodMap_["setRenderingCallback"] = MethodMetadata{1, setRenderingCallback};
  methodMap_["scheduleRenderingUpdate"] = MethodMetadata{1, scheduleRenderingUpdate};
}

} // namespace facebook::react
