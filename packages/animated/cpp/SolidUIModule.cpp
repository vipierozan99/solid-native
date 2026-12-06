#include "SolidUIModule.h"
#include "LayoutAnimator.h"

#include <deque>
#include <mutex>
#include <optional>
#include <unordered_set>

#if defined(__APPLE__)
#include <pthread.h>
#else
#include <unistd.h>
#endif

#include <jsi/JSIDynamic.h>
#include <react/renderer/animationbackend/AnimatedPropsBuilder.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/scheduler/Scheduler.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>
#include <worklets/Compat/StableApi.h>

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
    auto property = name.utf8(rt);
    if (property == "tag") {
      return tag;
    }
    if (property == "surfaceId") {
      return family->getSurfaceId();
    }
    return jsi::Value::undefined();
  }

  const std::shared_ptr<const ShadowNodeFamily> family;
  const Tag tag;
};

AnimationMutation mutation(const Target &target, folly::dynamic props, bool viaCommit) {
  AnimatedPropsBuilder builder;
  builder.rawProps = std::make_unique<RawProps>(std::move(props));
  return AnimationMutation{
      .tag = target.tag, .family = target.family, .props = builder.get(), .hasLayoutUpdates = viaCommit};
}

/**
 * `apply(updates, commit)` and `collect(surfaces, updates)`, called by the UI graph (and
 * `listen`, `unlisten`, `takeEvent`, `setResponder`, `setText`, `relayout` for UI-thread events, below) (src/graph.ts, UIApplier). Each update is
 * `[target, props, layout]`, with props as raw props, which reach the view on both of the
 * backend's paths (Android's mount ignores typed non-layout props on the commit path;
 * docs/ui-thread-spike.md, "Same frame").
 *
 * Every update is committed to the shadow tree, layout or not, in one commit per `apply`, as
 * Reanimated does by default. The backend's other path, writing non-layout props straight to
 * the views (`synchronouslyUpdateViewOnUIThread`), costs a JNI map per view per frame, and on
 * Android a copy of it into Java maps so later commits can't override it
 * (`overrideBySynchronousMountPropsAtMountingAndroid`): with 800 animated views on the
 * emulator that was 15% of the main thread and most of the Java garbage
 * (docs/benchmark.md, "Animations against Reanimated"). Through the commit, the shadow tree is
 * the one record of every value: a JS commit gets the latest from the backend's registry, and
 * a JS-thread change lands in the same frame as the JS commit it follows.
 *
 * Every `apply` with updates commits, so one that follows a JS commit (`commit` set) also
 * mounts that commit now, and nothing can show before it.
 */
class Applier : public jsi::HostObject {
 public:
  Applier(
      std::weak_ptr<UIManagerAnimationBackend> backend,
      UIManager *uiManager,
      std::shared_ptr<worklets::WorkletRuntime> uiRuntime,
      std::shared_ptr<worklets::Serializable> dispatcher)
      : state_(std::make_shared<State>(std::move(backend), uiManager, std::move(uiRuntime), std::move(dispatcher))) {}

  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    auto property = name.utf8(rt);
    if (property == "listen" || property == "unlisten") {
      auto on = property == "listen";
      return jsi::Function::createFromHostFunction(
          rt, name, 3, [state = state_, on](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 2) {
              throw jsi::JSError(rt, "listen(target, type, consume): expected at least two arguments");
            }
            auto target = args[0].asObject(rt).getHostObject<Target>(rt);
            auto consume = on && count > 2 && args[2].isBool() && args[2].getBool();
            state->listen(target, args[1].asString(rt).utf8(rt), on, consume);
            return jsi::Value::undefined();
          });
    }
    if (property == "progress") {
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
    if (property == "setResponder") {
      return jsi::Function::createFromHostFunction(
          rt, name, 2, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 2) {
              throw jsi::JSError(rt, "setResponder(target, on): expected two arguments");
            }
            state->setResponder(*args[0].asObject(rt).getHostObject<Target>(rt), args[1].getBool());
            return jsi::Value::undefined();
          });
    }
    if (property == "setText") {
      return jsi::Function::createFromHostFunction(
          rt, name, 5, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 5) {
              throw jsi::JSError(rt, "setText(target, eventCount, text, start, end): expected five arguments");
            }
            state->setText(
                *args[0].asObject(rt).getHostObject<Target>(rt),
                static_cast<int>(args[1].asNumber()),
                args[2].asString(rt).utf8(rt),
                static_cast<int>(args[3].asNumber()),
                static_cast<int>(args[4].asNumber()));
            return jsi::Value::undefined();
          });
    }
    if (property == "relayout") {
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 1) {
              throw jsi::JSError(rt, "relayout(target): expected one argument");
            }
            state->relayout(args[0].asObject(rt).getHostObject<Target>(rt));
            return jsi::Value::undefined();
          });
    }
    if (property == "takeEvent") {
      return jsi::Function::createFromHostFunction(
          rt, name, 0, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *, size_t) {
            return state->takeEvent(rt);
          });
    }
    if (property == "collect") {
      return jsi::Function::createFromHostFunction(
          rt, name, 2, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 2) {
              throw jsi::JSError(rt, "collect(surfaces, updates): expected two arguments");
            }
            state->collect(rt, args[0].asObject(rt).asArray(rt), args[1].asObject(rt).asArray(rt));
            return jsi::Value::undefined();
          });
    }
    if (property != "apply") {
      return jsi::Value::undefined();
    }
    return jsi::Function::createFromHostFunction(
        rt, name, 2, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
          if (count < 2) {
            throw jsi::JSError(rt, "apply(updates, commit): expected two arguments");
          }
          state->apply(rt, args[0].asObject(rt).asArray(rt), args[1].getBool());
          return jsi::Value::undefined();
        });
  }

 private:
  struct State : std::enable_shared_from_this<State> {
    State(
        std::weak_ptr<UIManagerAnimationBackend> backend,
        UIManager *uiManager,
        std::shared_ptr<worklets::WorkletRuntime> uiRuntime,
        std::shared_ptr<worklets::Serializable> dispatcher)
        : backend(std::move(backend)),
          uiManager(uiManager),
          uiRuntime(std::move(uiRuntime)),
          dispatcher(std::move(dispatcher)) {}

    ~State() {
      if (listener) {
        uiManager->removeEventListener(listener);
      }
    }

    // UI-thread events (`on<Event>UI` props). React Native hands every event to the UIManager's
    // listeners first, synchronously, on the thread that dispatches it (Android: the main
    // thread). The listener matches the event's target against the listened-to nodes (for
    // touches, the target's ancestors too: a touch targets the innermost view), queues a match,
    // and runs the graph's dispatcher on the UI runtime, under the runtime's lock. The
    // dispatcher, a worklet held as a Serializable (bound to no runtime, so it outlives a
    // reload safely), takes the queued events with `takeEvent`, which makes their payloads JS
    // values there. An event goes on to JS unless a match asked to consume it.

    struct Listening {
      std::shared_ptr<const ShadowNodeFamily> family;
      Tag tag;
      /** Event type → whether to consume it (keep it from JS). */
      std::unordered_map<std::string, bool> types;
    };

    struct Pending {
      Tag tag;
      Tag targetTag;
      std::string type;
      SharedEventPayload payload;
    };

    void listen(const std::shared_ptr<Target> &target, const std::string &type, bool on, bool consume) {
      std::lock_guard lock(eventsMutex);
      auto key = target->family.get();
      if (on) {
        auto &entry = listening[key];
        entry.family = target->family;
        entry.tag = target->tag;
        entry.types[type] = consume;
        if (!listener) {
          listener = std::make_shared<const EventListener>([weak = weak_from_this()](const RawEvent &event) {
            auto self = weak.lock();
            return self ? self->onEvent(event) : false;
          });
          uiManager->addEventListener(listener);
        }
        return;
      }
      auto it = listening.find(key);
      if (it == listening.end()) {
        return;
      }
      it->second.types.erase(type);
      if (it->second.types.empty()) {
        listening.erase(it);
      }
    }

    /**
     * Makes the node JS's responder, blocking native ones (a parent scroll view can't take the
     * touch), or clears it: what RN's responder system does on a grant, through the same
     * UIManager call (Android: `requestDisallowInterceptTouchEvent`, applied at the next frame).
     */
    void setResponder(const Target &target, bool on) {
      if (auto node = currentNode(target)) {
        uiManager->setIsJSResponder(node, on, true);
      }
    }

    /**
     * A text input's `setTextAndSelection` command, from the UI thread. `UIManager::dispatchCommand`
     * would go through the JS thread's runtime scheduler (it runs at the end of a JS task), so
     * this hands it to the scheduler's delegate directly, as the scheduler would: on Android,
     * `FabricUIManager.dispatchCommand` (any thread), which queues it for the next frame's
     * mount, before that frame is drawn.
     */
    void setText(const Target &target, int eventCount, const std::string &text, int start, int end) {
      auto node = currentNode(target);
      auto scheduler = dynamic_cast<Scheduler *>(uiManager->getDelegate());
      auto delegate = scheduler ? scheduler->getDelegate() : nullptr;
      if (!node || !delegate) {
        return;
      }
      delegate->schedulerDidDispatchCommand(
          ShadowView(*node), "setTextAndSelection", folly::dynamic::array(eventCount, text, start, end));
    }

    /**
     * Lays the node out again at the next frame: an empty layout update, committed from the
     * backend's frame callback, before that frame is drawn. Cloning a measured node dirties its
     * measurement, so it measures its content again. For a growing text input: its change event
     * comes while the edit is still being applied, before the text Fabric measures (Android's
     * cached spannable) is updated, so the frame callback is the first point that sees it. RN's
     * own relayout, a state update, waits for the JS thread's event beat.
     */
    void relayout(const std::shared_ptr<Target> &target) {
      auto strongBackend = backend.lock();
      if (!strongBackend) {
        return;
      }
      std::lock_guard lock(mutex);
      deferred.batch.push_back(mutation(*target, folly::dynamic::object(), true));
      if (!frameCallback) {
        frameCallback = strongBackend->start([weak = weak_from_this()](AnimationTimestamp) {
          auto self = weak.lock();
          return self ? self->takeDeferred() : AnimationMutations{};
        });
      }
    }

    /** The node's ShadowNode in its surface's current tree, or null if it isn't in it. */
    std::shared_ptr<const ShadowNode> currentNode(const Target &target) {
      std::shared_ptr<const ShadowNode> node;
      uiManager->getShadowTreeRegistry().visit(target.family->getSurfaceId(), [&](const ShadowTree &tree) {
        auto root = tree.getCurrentRevision().rootShadowNode;
        auto ancestors = target.family->getAncestors(*root);
        if (!ancestors.empty()) {
          auto &[parent, index] = ancestors.back();
          node = parent.get().getChildren().at(index);
        }
      });
      return node;
    }

    /** The UIManager's listener: queues matches and dispatches them; true to keep the event from JS. */
    bool onEvent(const RawEvent &event) {
      auto family = event.shadowNodeFamily.lock();
      if (!family) {
        return false;
      }
      bool consume = false;
      {
        std::lock_guard lock(eventsMutex);
        if (listening.empty()) {
          return false;
        }
        auto queued = events.size();
        auto match = [&](const ShadowNodeFamily &candidate) {
          auto it = listening.find(&candidate);
          if (it == listening.end()) {
            return;
          }
          auto type = it->second.types.find(event.type);
          if (type == it->second.types.end()) {
            return;
          }
          // Only the event's own target can consume it, never for touches (JS's responder
          // system needs every one).
          consume = consume || (type->second && &candidate == family.get());
          events.push_back(Pending{
              .tag = it->second.tag, .targetTag = family->getTag(), .type = event.type, .payload = event.eventPayload});
        };
        match(*family);
        if (event.type.starts_with("topTouch")) {
          uiManager->getShadowTreeRegistry().visit(family->getSurfaceId(), [&](const ShadowTree &tree) {
            auto root = tree.getCurrentRevision().rootShadowNode;
            auto ancestors = family->getAncestors(*root);
            for (auto it = ancestors.rbegin(); it != ancestors.rend(); ++it) {
              match(it->first.get().getFamily());
            }
          });
        }
        if (events.size() == queued) {
          return false;
        }
      }
      worklets::runSyncOnRuntime(uiRuntime, dispatcher);
      return consume && !event.type.starts_with("topTouch");
    }

    /** On the UI runtime, from the dispatcher: the next queued event, or undefined. */
    jsi::Value takeEvent(jsi::Runtime &rt) {
      Pending next;
      {
        std::lock_guard lock(eventsMutex);
        if (events.empty()) {
          return jsi::Value::undefined();
        }
        next = std::move(events.front());
        events.pop_front();
      }
      jsi::Object out(rt);
      out.setProperty(rt, "tag", next.tag);
      out.setProperty(rt, "target", next.targetTag);
      out.setProperty(rt, "type", jsi::String::createFromUtf8(rt, next.type));
      out.setProperty(rt, "payload", next.payload ? next.payload->asJSIValue(rt) : jsi::Value::undefined());
      return out;
    }

    void apply(jsi::Runtime &rt, const jsi::Array &updates, [[maybe_unused]] bool commit) {
      auto strongBackend = backend.lock();
      if (!strongBackend) {
        return;
      }
      // One mutation per node: the backend keeps one set of props per tag, and the graph sends
      // a node's layout and other props as separate updates.
      std::vector<std::pair<std::shared_ptr<Target>, folly::dynamic>> merged;
      std::unordered_map<Tag, size_t> byTag;
      auto size = updates.size(rt);
      for (size_t i = 0; i < size; i++) {
        auto update = updates.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
        auto target = update.getValueAtIndex(rt, 0).asObject(rt).getHostObject<Target>(rt);
        auto props = jsi::dynamicFromValue(rt, update.getValueAtIndex(rt, 1));
        auto [it, added] = byTag.try_emplace(target->tag, merged.size());
        if (added) {
          merged.emplace_back(std::move(target), std::move(props));
        } else {
          merged[it->second].second.update(props);
        }
      }
      AnimationMutations viaCommit;
      for (auto &[target, props] : merged) {
        viaCommit.batch.push_back(mutation(*target, std::move(props), true));
      }
      push(*strongBackend, std::move(viaCommit));
    }

    /**
     * Empties the registry of `surfaces`, then commits `updates` (live bindings' current props)
     * to put them back. The graph calls it from the JS thread, inside `runOnUISync`, so no JS
     * commit runs in between: the backend's commit hook never sees the emptied registry.
     */
    void collect(jsi::Runtime &rt, const jsi::Array &surfaces, const jsi::Array &updates) {
      auto strongBackend = backend.lock();
      if (!strongBackend) {
        return;
      }
      AnimationMutations restore;
      for (size_t i = 0, size = updates.size(rt); i < size; i++) {
        auto update = updates.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
        auto target = update.getValueAtIndex(rt, 0).asObject(rt).getHostObject<Target>(rt);
        restore.batch.push_back(mutation(*target, jsi::dynamicFromValue(rt, update.getValueAtIndex(rt, 1)), true));
      }
      for (size_t i = 0, size = surfaces.size(rt); i < size; i++) {
        strongBackend->clearRegistry(static_cast<SurfaceId>(surfaces.getValueAtIndex(rt, i).asNumber()));
      }
      push(*strongBackend, std::move(restore));
    }

    /** The backend's frame callback, on the main thread: hands over the queued relayouts. */
    AnimationMutations takeDeferred() {
      std::lock_guard lock(mutex);
      AnimationMutations taken;
      std::swap(taken, deferred);
      if (frameCallback) {
        if (auto strongBackend = backend.lock()) {
          strongBackend->stop(*frameCallback);
        }
        frameCallback.reset();
      }
      return taken;
    }

    static void push(UIManagerAnimationBackend &backend, AnimationMutations mutations) {
      if (mutations.batch.empty()) {
        return;
      }
      auto shared = std::make_shared<AnimationMutations>(std::move(mutations));
      backend.pushAnimationMutations([shared](AnimationTimestamp) { return std::move(*shared); });
    }

    const std::weak_ptr<UIManagerAnimationBackend> backend;
    std::mutex mutex;
    /** Relayouts, for the next frame. */
    AnimationMutations deferred;
    std::optional<CallbackId> frameCallback;

    UIManager *const uiManager;
    const std::shared_ptr<worklets::WorkletRuntime> uiRuntime;
    std::mutex eventsMutex;
    std::unordered_map<const ShadowNodeFamily *, Listening> listening;
    std::deque<Pending> events;
    const std::shared_ptr<worklets::Serializable> dispatcher;
    std::shared_ptr<const EventListener> listener;
  };

  std::shared_ptr<State> state_;
};

} // namespace

SolidUIModule::SolidUIModule(std::shared_ptr<CallInvoker> jsInvoker) : NativeSolidUICxxSpec(std::move(jsInvoker)) {}

jsi::Object SolidUIModule::createTarget(jsi::Runtime &rt, jsi::Object shadowNode) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, jsi::Value(rt, shadowNode));
  return jsi::Object::createFromHostObject(rt, std::make_shared<Target>(node->getFamilyShared(), node->getTag()));
}

jsi::Object SolidUIModule::createApplier(jsi::Runtime &rt, jsi::Object uiRuntimeHolder, jsi::Object dispatcher) {
  auto &uiManager = UIManagerBinding::getBinding(rt)->getUIManager();
  auto backend = uiManager.unstable_getAnimationBackend();
  if (backend.expired()) {
    throw jsi::JSError(
        rt,
        "@solid-native/animated: React Native's AnimationBackend is off. Turn on the feature flags "
        "useSharedAnimatedBackend and cxxNativeAnimatedEnabled (docs/animated.md).");
  }
  auto uiRuntime = worklets::getWorkletRuntimeFromHolder(rt, uiRuntimeHolder);
  auto serializableDispatcher = worklets::extractSerializable(
      rt,
      jsi::Value(rt, dispatcher),
      "@solid-native/animated: createApplier's dispatcher must be a serializable worklet.",
      worklets::Serializable::ValueType::WorkletType);
  return jsi::Object::createFromHostObject(
      rt, std::make_shared<Applier>(std::move(backend), &uiManager, std::move(uiRuntime), std::move(serializableDispatcher)));
}

void SolidUIModule::setLayoutTransition(jsi::Runtime &rt, double tag, jsi::Object config) {
  if (auto animator = LayoutAnimator::forRuntime(rt)) {
    animator->configure(static_cast<Tag>(tag), LayoutAnimator::Config::parse(jsi::dynamicFromValue(rt, jsi::Value(rt, config))));
  }
}

void SolidUIModule::clearLayoutTransition(jsi::Runtime &rt, double tag) {
  if (auto animator = LayoutAnimator::forRuntime(rt)) {
    animator->configure(static_cast<Tag>(tag), std::nullopt);
  }
}

void SolidUIModule::setTransitionOverlay(jsi::Runtime &rt, double surfaceId, double tag) {
  if (auto animator = LayoutAnimator::forRuntime(rt)) {
    animator->setOverlay(static_cast<SurfaceId>(surfaceId), static_cast<Tag>(tag));
  }
}

void SolidUIModule::setSharedTransitionStart(jsi::Runtime &rt, double tag, jsi::Object rect, jsi::Object config) {
  auto animator = LayoutAnimator::forRuntime(rt);
  if (!animator) {
    return;
  }
  auto number = [&](const char *key) { return static_cast<Float>(rect.getProperty(rt, key).asNumber()); };
  Rect pageRect{.origin = {.x = number("x"), .y = number("y")}, .size = {.width = number("width"), .height = number("height")}};
  animator->setSharedStart(
      static_cast<Tag>(tag), pageRect, LayoutAnimator::Config::parse(jsi::dynamicFromValue(rt, jsi::Value(rt, config))));
}

jsi::Object SolidUIModule::layoutTransitionStats(jsi::Runtime &rt) {
  jsi::Object out(rt);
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
  out.setProperty(rt, "lifted", static_cast<double>(s.lifted));
  out.setProperty(rt, "animating", static_cast<double>(s.animating));
  return out;
}

} // namespace facebook::react
