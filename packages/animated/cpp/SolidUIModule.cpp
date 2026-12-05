#include "SolidUIModule.h"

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
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>
#include <worklets/Compat/StableApi.h>

namespace facebook::react {

namespace {

/** Whether the caller is the process's main (UI) thread. */
bool onMainThread() {
#if defined(__APPLE__)
  return pthread_main_np() != 0;
#else
  // Linux, Android: the main thread's id is the process id.
  return gettid() == getpid();
#endif
}

/**
 * A committed node, as the UI graph addresses it: its family (the same for every clone of the
 * node, so it outlives the ShadowNode it was made from) and tag. Crosses to the UI runtime by
 * reference, like any host object.
 *
 * `pinned` holds the props that have been written straight to the view (see Applier), guarded
 * by the applier's mutex.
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
  std::unordered_set<std::string> pinned;
};

AnimationMutation mutation(const Target &target, folly::dynamic props, bool viaCommit) {
  AnimatedPropsBuilder builder;
  builder.rawProps = std::make_unique<RawProps>(std::move(props));
  return AnimationMutation{
      .tag = target.tag, .family = target.family, .props = builder.get(), .hasLayoutUpdates = viaCommit};
}

/**
 * `apply(updates, commit)` and `collect(surfaces, updates)`, called by the UI graph (and
 * `listen`, `unlisten`, `setDispatcher`, `takeEvent` for UI-thread events, below) (src/graph.ts, UIApplier). Each update is
 * `[target, props, layout]`, with props as raw props, which reach the view on both of the
 * backend's paths (Android's mount ignores typed non-layout props on the commit path;
 * docs/ui-thread-spike.md, "Same frame").
 *
 * Layout props are committed to the shadow tree. The rest are written straight to the views,
 * which only the main thread may do, and which pins the prop on Android: from then on the
 * view keeps the last direct value over every commit
 * (`overrideBySynchronousMountPropsAtMountingAndroid`). So:
 *
 * - On the main thread (the UI graph's own changes), non-layout props are written directly.
 * - Elsewhere (JS's changes: the graph runs on the JS thread inside `runOnUISync`), a
 *   non-layout prop that isn't pinned yet goes through the commit with the layout props, and
 *   lands in the same frame as the JS commit. A pinned one can only be changed directly, so
 *   it's queued for the backend's next frame callback, on the main thread: it may show one
 *   frame after the JS commit.
 *
 * The commit goes first. With `commit` set there always is one, even if empty: it mounts the
 * JS commit these changes follow, now, so nothing can show before it.
 */
class Applier : public jsi::HostObject {
 public:
  Applier(
      std::weak_ptr<UIManagerAnimationBackend> backend,
      UIManager *uiManager,
      std::shared_ptr<worklets::WorkletRuntime> uiRuntime)
      : state_(std::make_shared<State>(std::move(backend), uiManager, std::move(uiRuntime))) {}

  jsi::Value get(jsi::Runtime &rt, const jsi::PropNameID &name) override {
    auto property = name.utf8(rt);
    if (property == "listen" || property == "unlisten") {
      auto on = property == "listen";
      return jsi::Function::createFromHostFunction(
          rt, name, 2, [state = state_, on](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 2) {
              throw jsi::JSError(rt, "listen(target, type): expected two arguments");
            }
            auto target = args[0].asObject(rt).getHostObject<Target>(rt);
            state->listen(target, args[1].asString(rt).utf8(rt), on);
            return jsi::Value::undefined();
          });
    }
    if (property == "setDispatcher") {
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t) {
            state->setDispatcher(args[0].asObject(rt).asFunction(rt));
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
        std::shared_ptr<worklets::WorkletRuntime> uiRuntime)
        : backend(std::move(backend)), uiManager(uiManager), uiRuntime(std::move(uiRuntime)) {}

    ~State() {
      if (listener) {
        uiManager->removeEventListener(listener);
      }
      // A jsi::Function can only be released on its runtime's thread, with the runtime alive;
      // neither holds here, so the dispatcher is leaked (one per graph install).
      if (dispatcher) {
        new std::shared_ptr<jsi::Function>(std::move(dispatcher));
      }
    }

    // UI-thread events (`on<Event>UI` props). React Native hands every event to the UIManager's
    // listeners first, synchronously, on the thread that dispatches it (Android: the main
    // thread). The listener matches the event's target against the listened-to nodes (for
    // touches, the target's ancestors too: a touch targets the innermost view), queues a match,
    // and runs the graph's dispatcher on the UI runtime, under the runtime's lock. The
    // dispatcher takes the queued events with `takeEvent`, which makes their payloads JS
    // values there. Events still go on to JS.

    struct Listening {
      std::shared_ptr<const ShadowNodeFamily> family;
      Tag tag;
      std::unordered_set<std::string> types;
    };

    struct Pending {
      Tag tag;
      Tag targetTag;
      std::string type;
      SharedEventPayload payload;
    };

    void listen(const std::shared_ptr<Target> &target, const std::string &type, bool on) {
      std::lock_guard lock(eventsMutex);
      auto key = target->family.get();
      if (on) {
        auto &entry = listening[key];
        entry.family = target->family;
        entry.tag = target->tag;
        entry.types.insert(type);
        if (!listener) {
          listener = std::make_shared<const EventListener>([weak = weak_from_this()](const RawEvent &event) {
            if (auto self = weak.lock()) {
              self->onEvent(event);
            }
            return false;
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

    void setDispatcher(jsi::Function function) {
      std::lock_guard lock(eventsMutex);
      dispatcher = std::make_shared<jsi::Function>(std::move(function));
    }

    void onEvent(const RawEvent &event) {
      auto family = event.shadowNodeFamily.lock();
      if (!family) {
        return;
      }
      std::shared_ptr<jsi::Function> function;
      {
        std::lock_guard lock(eventsMutex);
        if (listening.empty() || !dispatcher) {
          return;
        }
        auto queued = events.size();
        auto match = [&](const ShadowNodeFamily &candidate) {
          auto it = listening.find(&candidate);
          if (it != listening.end() && it->second.types.contains(event.type)) {
            events.push_back(Pending{
                .tag = it->second.tag, .targetTag = family->getTag(), .type = event.type, .payload = event.eventPayload});
          }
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
          return;
        }
        function = dispatcher;
      }
      worklets::runSyncOnRuntime(uiRuntime, *function);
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

    void apply(jsi::Runtime &rt, const jsi::Array &updates, bool commit) {
      auto strongBackend = backend.lock();
      if (!strongBackend) {
        return;
      }
      auto onMain = onMainThread();
      AnimationMutations viaCommit;
      AnimationMutations direct;
      std::shared_ptr<Target> anyTarget;
      std::unique_lock lock(mutex);
      auto size = updates.size(rt);
      for (size_t i = 0; i < size; i++) {
        auto update = updates.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
        auto target = update.getValueAtIndex(rt, 0).asObject(rt).getHostObject<Target>(rt);
        auto isLayout = update.getValueAtIndex(rt, 2).getBool();
        auto props = jsi::dynamicFromValue(rt, update.getValueAtIndex(rt, 1));
        anyTarget = target;
        if (isLayout) {
          viaCommit.batch.push_back(mutation(*target, std::move(props), true));
          continue;
        }
        if (onMain) {
          for (auto &[key, value] : props.items()) {
            if (value.isNull()) {
              target->pinned.erase(key.asString());
            } else {
              target->pinned.insert(key.asString());
            }
          }
          direct.batch.push_back(mutation(*target, std::move(props), false));
          continue;
        }
        folly::dynamic committed = folly::dynamic::object();
        folly::dynamic later = folly::dynamic::object();
        for (auto &[key, value] : props.items()) {
          auto name = key.asString();
          if (target->pinned.contains(name)) {
            if (value.isNull()) {
              target->pinned.erase(name);
            }
            later[key] = value;
          } else {
            committed[key] = value;
          }
        }
        if (!committed.empty()) {
          viaCommit.batch.push_back(mutation(*target, std::move(committed), true));
        }
        if (!later.empty()) {
          deferred.batch.push_back(mutation(*target, std::move(later), false));
        }
      }
      if (commit && viaCommit.batch.empty() && anyTarget) {
        // An empty update: a commit that changes nothing, to mount the JS commit now.
        viaCommit.batch.push_back(mutation(*anyTarget, folly::dynamic::object(), true));
      }
      // Pushed without the lock: a commit can take a while, and the frame callback needs it.
      lock.unlock();
      push(*strongBackend, std::move(viaCommit));
      push(*strongBackend, std::move(direct));
      lock.lock();
      if (!deferred.batch.empty() && !frameCallback) {
        frameCallback = strongBackend->start([weak = weak_from_this()](AnimationTimestamp) {
          auto self = weak.lock();
          return self ? self->takeDeferred() : AnimationMutations{};
        });
      }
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

    /** The backend's frame callback, on the main thread: hands over the queued direct writes. */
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
    /** Direct writes requested off the main thread, for the next frame. */
    AnimationMutations deferred;
    std::optional<CallbackId> frameCallback;

    UIManager *const uiManager;
    const std::shared_ptr<worklets::WorkletRuntime> uiRuntime;
    std::mutex eventsMutex;
    std::unordered_map<const ShadowNodeFamily *, Listening> listening;
    std::deque<Pending> events;
    std::shared_ptr<jsi::Function> dispatcher;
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

jsi::Object SolidUIModule::createApplier(jsi::Runtime &rt, jsi::Object uiRuntimeHolder) {
  auto &uiManager = UIManagerBinding::getBinding(rt)->getUIManager();
  auto backend = uiManager.unstable_getAnimationBackend();
  if (backend.expired()) {
    throw jsi::JSError(
        rt,
        "@solid-native/animated: React Native's AnimationBackend is off. Turn on the feature flags "
        "useSharedAnimatedBackend and cxxNativeAnimatedEnabled (docs/animated.md).");
  }
  auto uiRuntime = worklets::getWorkletRuntimeFromHolder(rt, uiRuntimeHolder);
  return jsi::Object::createFromHostObject(rt, std::make_shared<Applier>(std::move(backend), &uiManager, std::move(uiRuntime)));
}

} // namespace facebook::react
