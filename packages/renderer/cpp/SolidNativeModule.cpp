#include "SolidNativeModule.h"
#include "MountPipeline.h"

#include <glog/logging.h>
#include <react/renderer/runtimescheduler/RuntimeScheduler.h>
#include <react/renderer/runtimescheduler/RuntimeSchedulerBinding.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/UIManagerCommitHook.h>

#include <mutex>
#include <unordered_map>

namespace facebook::react {

namespace {

/**
 * Re-lays out a surface on the first JS commit after its size changed.
 *
 * When a surface's size changes, React Native commits a clone of the root with the new layout
 * constraints (`SurfaceHandler::constraintLayout`), on the thread that measured it: Android's
 * main thread. Fabric only updates the ShadowNodes JS holds for commits on the JS thread, so
 * the renderer's nodes keep the layout from before. The next JS commit builds on those: if it
 * changes no layout (a color), Yoga sees the root's old children replaced by clean ones with
 * the same styles, keeps the root clean (`YogaLayoutableShadowNode::updateYogaChildren`) and
 * skips layout, and the old layout comes back until a commit changes layout. Seen as a screen
 * that stays shrink-wrapped when JS commits before the surface was measured
 * (docs/architecture.md, §14).
 *
 * The hook remembers the constraints each surface's last JS commit (`completeRoot`, source
 * React) was laid out with, and dirties the root of a JS commit whose constraints differ. Yoga
 * then lays the root out again, and its children with it, from their caches where their
 * constraints didn't change.
 */
class ConstraintsHook : public UIManagerCommitHook {
 public:
  void commitHookWasRegistered(const UIManager & /*uiManager*/) noexcept override {}
  void commitHookWasUnregistered(const UIManager & /*uiManager*/) noexcept override {}

  RootShadowNode::Unshared shadowTreeWillCommit(
      const ShadowTree &shadowTree,
      const RootShadowNode::Shared & /*oldRootShadowNode*/,
      const RootShadowNode::Unshared &newRootShadowNode,
      const ShadowTreeCommitOptions &commitOptions) noexcept override {
    if (commitOptions.source != ShadowTreeCommitSource::React) {
      return newRootShadowNode;
    }
    const auto &constraints = newRootShadowNode->getConcreteProps().layoutConstraints;
    {
      std::lock_guard lock(mutex_);
      auto [it, inserted] = constraints_.try_emplace(shadowTree.getSurfaceId(), constraints);
      if (inserted || it->second == constraints) {
        return newRootShadowNode;
      }
      it->second = constraints;
    }
    newRootShadowNode->dirtyLayout();
    return newRootShadowNode;
  }

  /**
   * Registers the hook with the runtime's UIManager, once per UIManagerBinding (one per JS
   * runtime, so a reload registers it with the new one).
   */
  void registerWith(jsi::Runtime &rt) {
    auto binding = UIManagerBinding::getBinding(rt);
    if (!binding) {
      return;
    }
    std::lock_guard lock(mutex_);
    if (binding_.lock() == binding) {
      return;
    }
    binding_ = binding;
    binding->getUIManager().registerCommitHook(*this);
  }

 private:
  std::mutex mutex_;
  std::unordered_map<SurfaceId, LayoutConstraints> constraints_;
  std::weak_ptr<UIManagerBinding> binding_;
};

/** Never destroyed: UIManagers keep a reference to their hooks and never unregister it. */
ConstraintsHook &constraintsHook() {
  static auto *hook = new ConstraintsHook();
  return *hook;
}

} // namespace

SolidNativeModule::SolidNativeModule(std::shared_ptr<CallInvoker> jsInvoker)
    : NativeSolidNativeCxxSpec(std::move(jsInvoker)) {}

void SolidNativeModule::setRenderingCallback(jsi::Runtime &rt, jsi::Function callback) {
  *renderingCallback_ = std::move(callback);
  MountPipeline::registerWith(rt);
  constraintsHook().registerWith(rt);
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
