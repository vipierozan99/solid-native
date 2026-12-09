#include "SolidUIModule.h"
#include "LayoutAnimator.h"

#include <algorithm>
#include <vector>

#include <jsi/JSIDynamic.h>
#include <react/renderer/uimanager/primitives.h>

namespace facebook::react {

namespace {

/** `progress(id, value)` on the UI runtime: a UI value driving layout transitions (src/graph.ts). */
class Progress : public jsi::HostObject {
 public:
  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    if (name.utf8(rt) != "progress") {
      return jsi::Value::undefined();
    }
    // A layout transition's progress value (LayoutAnimator, `Config::progress`), from the graph.
    return jsi::Function::createFromHostFunction(
        rt, name, 2, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
          if (count < 2) {
            throw jsi::JSError(rt, "progress(id, value): expected two arguments");
          }
          if (auto animator = LayoutAnimator::current()) {
            animator->setProgress(static_cast<int>(args[0].asNumber()), args[1].asNumber());
          }
          return jsi::Value::undefined();
        });
  }
};

} // namespace

SolidUIModule::SolidUIModule(std::shared_ptr<CallInvoker> jsInvoker) : NativeSolidUICxxSpec(std::move(jsInvoker)) {}

jsi::Object SolidUIModule::createProgress(jsi::Runtime &rt) {
  return jsi::Object::createFromHostObject(rt, std::make_shared<Progress>());
}

void SolidUIModule::installTransitions(jsi::Runtime &rt) {
  auto animator = LayoutAnimator::forRuntime(rt);
  // The emitter, not the module: the animator may outlive this module object.
  auto emitter = eventEmitterMap_["onSharedEnd"];
  animator->setOnSharedEnd([emitter](Tag tag) {
    static_cast<AsyncEventEmitter<jsi::Value> &>(*emitter).emit(
        [tag](jsi::Runtime & /*rt*/) { return jsi::Value(static_cast<double>(tag)); });
  });
}

void SolidUIModule::setTransition(jsi::Runtime &rt, jsi::Object shadowNode, std::optional<jsi::Object> config) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, jsi::Value(rt, shadowNode));
  auto value = config ? jsi::dynamicFromValue(rt, jsi::Value(rt, *config)) : folly::dynamic(nullptr);
  LayoutAnimator::forRuntime(rt)->setTransition(node->getFamilyShared(), value);
}

void SolidUIModule::setSharedStart(jsi::Runtime &rt, jsi::Object shadowNode, jsi::Object start, std::optional<jsi::Object> source) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, jsi::Value(rt, shadowNode));
  std::shared_ptr<const ShadowNodeFamily> sourceFamily;
  if (source) {
    sourceFamily = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, jsi::Value(rt, *source))->getFamilyShared();
  }
  LayoutAnimator::forRuntime(rt)->setSharedStart(node->getFamilyShared(), jsi::dynamicFromValue(rt, jsi::Value(rt, start)), sourceFamily);
}

jsi::Object SolidUIModule::layoutTransitionStats(jsi::Runtime &rt) {
  jsi::Object out(rt);
  auto pipeline = MountPipeline::instance().stats();
  out.setProperty(rt, "lifted", static_cast<double>(pipeline.lifted));
  out.setProperty(rt, "reparented", static_cast<double>(pipeline.moves.moved));
  out.setProperty(rt, "hoisted", static_cast<double>(pipeline.moves.hoisted));
  auto animator = LayoutAnimator::forRuntime(rt);
  if (!animator) {
    return out;
  }
  auto s = animator->stats();
  out.setProperty(rt, "started", static_cast<double>(s.started));
  out.setProperty(rt, "retargeted", static_cast<double>(s.retargeted));
  out.setProperty(rt, "moves", static_cast<double>(s.moves));
  out.setProperty(rt, "shared", static_cast<double>(s.shared));
  out.setProperty(rt, "finished", static_cast<double>(s.finished));
  out.setProperty(rt, "frames", static_cast<double>(s.frames));
  out.setProperty(rt, "reflows", static_cast<double>(s.reflows));
  out.setProperty(rt, "reflowFrames", static_cast<double>(s.reflowFrames));
  out.setProperty(rt, "animating", static_cast<double>(s.animating));
  out.setProperty(rt, "reflowing", static_cast<double>(s.reflowing));
  return out;
}

void SolidUIModule::setLayoutTrace(jsi::Runtime &rt, bool enabled) {
  MountPipeline::instance().setTracing(enabled);
  if (auto animator = LayoutAnimator::forRuntime(rt)) {
    animator->setTracing(enabled);
  }
}

jsi::Array SolidUIModule::takeLayoutTrace(jsi::Runtime &rt) {
  auto events = MountPipeline::instance().takeTrace();
  if (auto animator = LayoutAnimator::forRuntime(rt)) {
    auto own = animator->takeTrace();
    events.insert(events.end(), std::make_move_iterator(own.begin()), std::make_move_iterator(own.end()));
  }
  // One clock: within a transaction the animator's step comes before the overlay it leads to.
  std::stable_sort(events.begin(), events.end(), [](const folly::dynamic &a, const folly::dynamic &b) {
    return a["time"].asDouble() < b["time"].asDouble();
  });
  auto out = jsi::Array(rt, events.size());
  for (size_t i = 0; i < events.size(); i++) {
    out.setValueAtIndex(rt, i, jsi::valueFromDynamic(rt, events[i]));
  }
  return out;
}

} // namespace facebook::react
