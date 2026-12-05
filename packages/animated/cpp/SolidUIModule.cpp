#include "SolidUIModule.h"

#include <jsi/JSIDynamic.h>
#include <react/renderer/animationbackend/AnimatedPropsBuilder.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>

namespace facebook::react {

namespace {

/**
 * A committed node, as the UI graph addresses it: its family (the same for every clone of the
 * node, so it outlives the ShadowNode it was made from) and tag. Crosses to the UI runtime by
 * reference, like any host object.
 */
class Target : public jsi::HostObject {
 public:
  Target(std::shared_ptr<const ShadowNodeFamily> family, Tag tag) : family(std::move(family)), tag(tag) {}

  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    if (name.utf8(rt) == "tag") {
      return tag;
    }
    return jsi::Value::undefined();
  }

  const std::shared_ptr<const ShadowNodeFamily> family;
  const Tag tag;
};

/**
 * `apply(updates, commit)`, called by the UI graph on the UI thread (src/graph.ts, UIApplier).
 * Each update is `[target, props, layout]`, with props as raw props, which reach the view on
 * both of the backend's paths (Android's mount ignores typed non-layout props on the commit
 * path; docs/ui-thread-spike.md, "Same frame").
 *
 * Layout updates are committed to the shadow tree, the rest written straight to the views,
 * in two pushes: the backend sends a whole batch down one path, and a non-layout prop must
 * never take the commit path once it has been written directly, or Android pins it to the
 * direct value (`overrideBySynchronousMountPropsAtMountingAndroid`). The commit goes first.
 * With `commit` set there always is one, even if empty: it mounts the JS commit these
 * changes follow, now, so the direct writes can't show before it.
 */
class Applier : public jsi::HostObject {
 public:
  explicit Applier(std::weak_ptr<UIManagerAnimationBackend> backend) : backend_(std::move(backend)) {}

  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    if (name.utf8(rt) != "apply") {
      return jsi::Value::undefined();
    }
    return jsi::Function::createFromHostFunction(
        rt, name, 2, [backend = backend_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
          if (count < 2) {
            throw jsi::JSError(rt, "apply(updates, commit): expected two arguments");
          }
          apply(rt, backend, args[0].asObject(rt).asArray(rt), args[1].getBool());
          return jsi::Value::undefined();
        });
  }

 private:
  static void apply(
      jsi::Runtime &rt,
      const std::weak_ptr<UIManagerAnimationBackend> &weakBackend,
      const jsi::Array &updates,
      bool commit) {
    auto backend = weakBackend.lock();
    if (!backend) {
      return;
    }
    AnimationMutations layout;
    AnimationMutations direct;
    std::shared_ptr<Target> anyTarget;
    auto size = updates.size(rt);
    for (size_t i = 0; i < size; i++) {
      auto update = updates.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
      auto target = update.getValueAtIndex(rt, 0).asObject(rt).getHostObject<Target>(rt);
      auto isLayout = update.getValueAtIndex(rt, 2).getBool();
      AnimatedPropsBuilder builder;
      builder.rawProps = std::make_unique<RawProps>(jsi::dynamicFromValue(rt, update.getValueAtIndex(rt, 1)));
      (isLayout ? layout : direct)
          .batch.push_back(AnimationMutation{
              .tag = target->tag, .family = target->family, .props = builder.get(), .hasLayoutUpdates = isLayout});
      anyTarget = target;
    }
    if (commit && layout.batch.empty() && anyTarget) {
      // An empty update: a commit that changes nothing, to mount the JS commit now.
      AnimatedPropsBuilder builder;
      builder.rawProps = std::make_unique<RawProps>(folly::dynamic::object());
      layout.batch.push_back(AnimationMutation{
          .tag = anyTarget->tag, .family = anyTarget->family, .props = builder.get(), .hasLayoutUpdates = true});
    }
    push(*backend, std::move(layout));
    push(*backend, std::move(direct));
  }

  static void push(UIManagerAnimationBackend &backend, AnimationMutations mutations) {
    if (mutations.batch.empty()) {
      return;
    }
    auto shared = std::make_shared<AnimationMutations>(std::move(mutations));
    backend.pushAnimationMutations([shared](AnimationTimestamp) { return std::move(*shared); });
  }

  std::weak_ptr<UIManagerAnimationBackend> backend_;
};

} // namespace

SolidUIModule::SolidUIModule(std::shared_ptr<CallInvoker> jsInvoker) : NativeSolidUICxxSpec(std::move(jsInvoker)) {}

jsi::Object SolidUIModule::createTarget(jsi::Runtime &rt, jsi::Object shadowNode) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, jsi::Value(rt, shadowNode));
  return jsi::Object::createFromHostObject(rt, std::make_shared<Target>(node->getFamilyShared(), node->getTag()));
}

jsi::Object SolidUIModule::createApplier(jsi::Runtime &rt) {
  auto backend = UIManagerBinding::getBinding(rt)->getUIManager().unstable_getAnimationBackend();
  if (backend.expired()) {
    throw jsi::JSError(
        rt,
        "@solid-native/animated: React Native's AnimationBackend is off. Turn on the feature flags "
        "useSharedAnimatedBackend and cxxNativeAnimatedEnabled (docs/animated.md).");
  }
  return jsi::Object::createFromHostObject(rt, std::make_shared<Applier>(std::move(backend)));
}

} // namespace facebook::react
