// M3 spike, not product code: drives one view's props from the UI thread through RN's C++
// AnimationBackend (react/renderer/animationbackend), to learn whether a React-free app can
// own UI-thread values. Results: docs/animated.md, "RN's AnimationBackend" and "Same frame".
//
// JS: nativeModuleProxy.SolidUISpike.start(shadowNode, mode) -> id (or -1 without a backend)
//     nativeModuleProxy.SolidUISpike.stop(id)
//     nativeModuleProxy.SolidUISpike.createUpdater(shadowNode, mode) -> { push(value), pushes },
//       for a worklet to drive the view from the UI runtime
// mode "transform": translateX, a non-layout prop (applied on the UI thread, no commit).
// mode "width":     width, a layout prop (committed to the shadow tree from the UI thread).
//     nativeModuleProxy.SolidUISpike.pushFromJS(shadowNode, value, kind)
//       applies one value from the JS thread through the backend's commit path, for the
//       same-frame check (docs/animated.md, "Same frame"; screen `frame`).
#include <android/log.h>
#include <unistd.h>

#include <atomic>
#include <cmath>

#include <ReactCommon/TurboModule.h>
#include <react/renderer/animationbackend/AnimatedPropsBuilder.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>

#include "SolidUISpike.h"

namespace facebook::react {

namespace {

constexpr const char *kTag = "SolidUISpike";

/** 100..300 dp, one cycle every 2 s. */
float wave(double ms) {
  return 200.0f + 100.0f * static_cast<float>(std::sin(2 * M_PI * ms / 2000.0));
}

jsi::Value start(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, args[0]);
  auto layout = args[1].getString(rt).utf8(rt) == "width";
  auto &uiManager = UIManagerBinding::getBinding(rt)->getUIManager();
  auto backend = uiManager.unstable_getAnimationBackend().lock();
  if (!backend) {
    __android_log_print(ANDROID_LOG_WARN, kTag, "no AnimationBackend (useSharedAnimatedBackend is off)");
    return -1;
  }
  auto family = node->getFamilyShared();
  auto tag = node->getTag();
  auto frames = std::make_shared<int>(0);
  auto id = backend->start([family, tag, layout, frames](AnimationTimestamp timestamp) {
    auto value = wave(timestamp.count());
    AnimatedPropsBuilder builder;
    if (layout) {
      builder.setWidth(yoga::StyleSizeLength::points(value));
    } else {
      builder.setTransform(Transform::Translate(value, 0, 0));
    }
    if ((*frames)++ % 60 == 0) {
      __android_log_print(ANDROID_LOG_INFO, kTag, "frame %d value=%.1f", *frames, value);
    }
    AnimationMutations mutations;
    mutations.batch.push_back(
        AnimationMutation{.tag = tag, .family = family, .props = builder.get(), .hasLayoutUpdates = layout});
    return mutations;
  });
  __android_log_print(ANDROID_LOG_INFO, kTag, "started id=%llu tag=%d mode=%s", (unsigned long long)id, tag, layout ? "width" : "transform");
  return static_cast<double>(id);
}

/**
 * Handed to a worklet, which calls `push(value)` on the UI runtime once per frame: applies
 * the value through the backend right away, on the calling (UI) thread. Worklets copy host
 * objects into the UI runtime by reference, so this one C++ object serves both runtimes.
 */
class Updater : public jsi::HostObject {
 public:
  Updater(std::weak_ptr<UIManagerAnimationBackend> backend, std::shared_ptr<const ShadowNodeFamily> family, Tag tag, bool layout)
      : backend_(std::move(backend)), family_(std::move(family)), tag_(tag), layout_(layout) {}

  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    auto property = name.utf8(rt);
    if (property == "pushes") {
      return pushes_.load();
    }
    if (property == "push") {
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [this](jsi::Runtime &, const jsi::Value &, const jsi::Value *args, size_t) {
            push(static_cast<float>(args[0].asNumber()));
            return jsi::Value::undefined();
          });
    }
    return jsi::Value::undefined();
  }

 private:
  void push(float value) {
    auto backend = backend_.lock();
    if (!backend) {
      return;
    }
    auto count = pushes_++;
    if (count % 60 == 0) {
      __android_log_print(ANDROID_LOG_INFO, kTag, "push %d value=%.1f on tid %d", count, value, gettid());
    }
    backend->pushAnimationMutations([this, value](AnimationTimestamp) {
      AnimatedPropsBuilder builder;
      if (layout_) {
        builder.setWidth(yoga::StyleSizeLength::points(value));
      } else {
        builder.setTransform(Transform::Translate(value, 0, 0));
      }
      AnimationMutations mutations;
      mutations.batch.push_back(
          AnimationMutation{.tag = tag_, .family = family_, .props = builder.get(), .hasLayoutUpdates = layout_});
      return mutations;
    });
  }

  std::weak_ptr<UIManagerAnimationBackend> backend_;
  std::shared_ptr<const ShadowNodeFamily> family_;
  Tag tag_;
  bool layout_;
  std::atomic<int> pushes_{0};
};

jsi::Value createUpdater(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, args[0]);
  auto layout = args[1].getString(rt).utf8(rt) == "width";
  auto backend = UIManagerBinding::getBinding(rt)->getUIManager().unstable_getAnimationBackend();
  __android_log_print(ANDROID_LOG_INFO, kTag, "createUpdater on tid %d", gettid());
  return jsi::Object::createFromHostObject(
      rt, std::make_shared<Updater>(backend, node->getFamilyShared(), node->getTag(), layout));
}

jsi::Value stop(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto &uiManager = UIManagerBinding::getBinding(rt)->getUIManager();
  if (auto backend = uiManager.unstable_getAnimationBackend().lock()) {
    backend->stop(static_cast<CallbackId>(args[0].asNumber()));
  }
  return jsi::Value::undefined();
}

/**
 * Applies one value to the node now, on the calling (JS) thread, through the backend's commit
 * path (`hasLayoutUpdates`): the registry takes the value and the backend commits it to the
 * shadow tree. The direct path (synchronouslyUpdateViewOnUIThread) is UI-thread only on
 * Android (FabricUIManager asserts it), so a value coming from JS must take this one.
 *
 * kind "typed": translateX as a typed prop (AnimatedPropsBuilder::setTransform).
 * kind "raw":   translateX as raw props, which is what Android's mount reads.
 * kind "width": width = 80 + value dp, a layout prop.
 */
jsi::Value pushFromJS(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, args[0]);
  auto value = static_cast<float>(args[1].asNumber());
  auto kind = args[2].getString(rt).utf8(rt);
  auto backend = UIManagerBinding::getBinding(rt)->getUIManager().unstable_getAnimationBackend().lock();
  if (!backend) {
    return false;
  }
  auto family = node->getFamilyShared();
  auto tag = node->getTag();
  backend->pushAnimationMutations([family, tag, value, kind](AnimationTimestamp) {
    AnimatedPropsBuilder builder;
    if (kind == "width") {
      builder.setWidth(yoga::StyleSizeLength::points(80 + value));
    } else if (kind == "raw") {
      folly::dynamic translate = folly::dynamic::object("translateX", value);
      folly::dynamic props = folly::dynamic::object("transform", folly::dynamic::array(translate));
      builder.rawProps = std::make_unique<RawProps>(std::move(props));
    } else {
      builder.setTransform(Transform::Translate(value, 0, 0));
    }
    AnimationMutations mutations;
    mutations.batch.push_back(
        AnimationMutation{.tag = tag, .family = family, .props = builder.get(), .hasLayoutUpdates = true});
    return mutations;
  });
  return true;
}

} // namespace

SolidUISpike::SolidUISpike(std::shared_ptr<CallInvoker> jsInvoker) : TurboModule(kModuleName, std::move(jsInvoker)) {
  methodMap_["start"] = MethodMetadata{2, start};
  methodMap_["stop"] = MethodMetadata{1, stop};
  methodMap_["createUpdater"] = MethodMetadata{2, createUpdater};
  methodMap_["pushFromJS"] = MethodMetadata{3, pushFromJS};
}

} // namespace facebook::react
