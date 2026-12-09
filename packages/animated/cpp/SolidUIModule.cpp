#include "SolidUIModule.h"
#include "LayoutAnimator.h"

#include <algorithm>
#include <deque>
#include <functional>
#include <iterator>
#include <mutex>
#include <optional>
#include <tuple>
#include <unordered_set>
#include <vector>

#if defined(__APPLE__)
#include <pthread.h>
#else
#include <unistd.h>
#endif

#include <jsi/JSIDynamic.h>
#include <react/renderer/animationbackend/AnimatedPropsBuilder.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/core/LayoutableShadowNode.h>
#include <react/renderer/scheduler/Scheduler.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>
#include <worklets/Compat/StableApi.h>
#if defined(__ANDROID__)
#include <fbjni/fbjni.h>
#endif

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

/**
 * A text input's text on the main thread: @vipierozan99/solid-native-core's SolidTextInputs
 * (android/src/main/java/dev/solidnative/core/SolidTextInputs.kt), through JNI. Writes apply
 * now (or, during a keystroke, at the front of the main queue) instead of at the next mount,
 * so their result is known; `composing` reads the keyboard's word in progress. Without core's
 * Android library (an app that didn't autolink it), `available` is false and writes go as the
 * `setTextAndSelection` command, applied at the next mount with an unknown result.
 */
namespace TextInputs {
/** An edit to decide: the state before, the state it would leave, the edit, its source. */
struct DecideRequest {
  int tag;
  std::string prevText;
  std::vector<int> prev; // selection start, end, composing start, end (-1: none)
  std::string nextText;
  std::vector<int> next;
  std::vector<int> edit; // start, end of prevText replaced by editText (-1: no text change)
  std::string editText;
  std::string source;
};

/** The text and selection to apply. */
struct Decision {
  std::string text;
  int start;
  int end;
};

/** Whether core's inputs decide their edits before applying them (`decideNative` registered). */
bool &owned() {
  static bool value = false;
  return value;
}

/** The live applier's decide, or empty. */
std::function<std::optional<Decision>(DecideRequest)> &decideHook() {
  static std::function<std::optional<Decision>(DecideRequest)> hook;
  return hook;
}

jsi::Value stateObject(jsi::Runtime &rt, const std::string &text, const std::vector<int> &range) {
  jsi::Object state(rt);
  state.setProperty(rt, "text", jsi::String::createFromUtf8(rt, text));
  jsi::Object selection(rt);
  selection.setProperty(rt, "start", range[0]);
  selection.setProperty(rt, "end", range[1]);
  state.setProperty(rt, "selection", selection);
  if (range[2] >= 0) {
    jsi::Object composing(rt);
    composing.setProperty(rt, "start", range[2]);
    composing.setProperty(rt, "end", range[3]);
    state.setProperty(rt, "composing", composing);
  } else {
    state.setProperty(rt, "composing", jsi::Value::null());
  }
  return state;
}

#if defined(__ANDROID__)
struct JSolidTextInputs : jni::JavaClass<JSolidTextInputs> {
  static constexpr auto kJavaDescriptor = "Ldev/solidnative/core/SolidTextInputs;";
};

/** The class, or null when core's Android library isn't in the app. Looked up once, on the main thread. */
jni::alias_ref<jclass> javaClass() {
  static jni::global_ref<jclass> found = []() -> jni::global_ref<jclass> {
    try {
      return jni::make_global(JSolidTextInputs::javaClassStatic());
    } catch (const std::exception &) {
      return jni::global_ref<jclass>();
    }
  }();
  return found;
}

bool available() {
  return static_cast<bool>(javaClass());
}

/** 1 applied (or posted), 0 refused, -1 no such input. */
int write(Tag tag, int eventCount, const std::optional<std::string> &text, int start, int end, bool endComposing, bool deferred) {
  static const auto method = javaClass()->getStaticMethod<jint(jint, jint, jstring, jint, jint, jboolean, jboolean)>("write");
  auto jtext = text ? jni::make_jstring(*text) : jni::local_ref<jni::JString>();
  return method(javaClass(), tag, eventCount, jtext.get(), start, end, endComposing, deferred);
}

std::optional<std::pair<int, int>> composing(Tag tag) {
  static const auto method = javaClass()->getStaticMethod<jni::JArrayInt(jint)>("composing");
  auto range = method(javaClass(), tag);
  if (!range) {
    return std::nullopt;
  }
  auto values = range->getRegion(0, 2);
  return std::make_pair(static_cast<int>(values[0]), static_cast<int>(values[1]));
}

bool busy(Tag tag) {
  static const auto method = javaClass()->getStaticMethod<jboolean(jint)>("busy");
  return method(javaClass(), tag);
}

/**
 * Deciding an edit before it's applied (docs/textinput.md, "Owning the edit"): core's
 * SolidEditText calls `SolidTextInputs.decideNative` on the main thread with the state before,
 * the state the edit would leave, the edit and its source. The applier's state runs the graph's
 * dispatcher, which takes the request (`takeDecide`), runs the input's controller
 * (`__solidDecide`, set by core's TextInput) and gives the decision back (`setDecision`). It
 * returns the text to apply, or null to apply the edit as is; `out` gets the selection.
 */
std::vector<int> ints(jni::alias_ref<jni::JArrayInt> array) {
  auto region = array->getRegion(0, array->size());
  return std::vector<int>(region.get(), region.get() + array->size());
}

jni::local_ref<jni::JString> decideNative(
    jni::alias_ref<jclass>,
    jint tag,
    jni::alias_ref<jni::JString> prevText,
    jni::alias_ref<jni::JArrayInt> prev,
    jni::alias_ref<jni::JString> nextText,
    jni::alias_ref<jni::JArrayInt> next,
    jni::alias_ref<jni::JArrayInt> edit,
    jni::alias_ref<jni::JString> editText,
    jni::alias_ref<jni::JString> source,
    jni::alias_ref<jni::JArrayInt> out) {
  auto &hook = decideHook();
  if (!hook) {
    return nullptr;
  }
  auto decided = hook(DecideRequest{
      .tag = tag,
      .prevText = prevText->toStdString(),
      .prev = ints(prev),
      .nextText = nextText->toStdString(),
      .next = ints(next),
      .edit = ints(edit),
      .editText = editText->toStdString(),
      .source = source->toStdString()});
  if (!decided) {
    return nullptr;
  }
  jint selection[2] = {decided->start, decided->end};
  out->setRegion(0, 2, selection);
  return jni::make_jstring(decided->text);
}

/** Gives core's SolidTextInputs `decideNative` (once; the hook follows the live applier). */
void installDecider() {
  static bool registered = false;
  if (registered) {
    return;
  }
  registered = true;
  // On the JS thread: the app's class loader, to find core's class (javaClass() caches it).
  jni::ThreadScope::WithClassLoader([] {
    if (!available()) {
      return;
    }
    javaClass()->registerNatives({makeNativeMethod("decideNative", decideNative)});
    owned() = true;
  });
}
#else
bool available() {
  return false;
}
int write(Tag, int, const std::optional<std::string> &, int, int, bool, bool) {
  return -1;
}
std::optional<std::pair<int, int>> composing(Tag) {
  return std::nullopt;
}
bool busy(Tag) {
  return false;
}
void installDecider() {}
#endif
} // namespace TextInputs

AnimationMutation mutation(const Target &target, folly::dynamic props, bool viaCommit) {
  AnimatedPropsBuilder builder;
  builder.rawProps = std::make_unique<RawProps>(std::move(props));
  return AnimationMutation{
      .tag = target.tag, .family = target.family, .props = builder.get(), .hasLayoutUpdates = viaCommit};
}

/**
 * `apply(updates)` and `collect(surfaces, updates)`, called by the UI graph (and
 * `listen`, `unlisten`, `takeEvent`, `setText`, `relayout` for UI-thread events, below) (src/graph.ts, UIApplier). Each update is
 * `[target, props]`, with props as raw props, which reach the view on both of the
 * backend's paths (Android's mount ignores typed non-layout props on the commit path;
 * docs/animated.md, "Same frame").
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
      : state_(std::make_shared<State>(std::move(backend), uiManager, std::move(uiRuntime), std::move(dispatcher))) {
    // The newest applier decides text input edits (a reload makes a new one).
    TextInputs::decideHook() = [weak = std::weak_ptr<State>(state_)](TextInputs::DecideRequest request) {
      auto state = weak.lock();
      return state ? state->decide(std::move(request)) : std::optional<TextInputs::Decision>();
    };
  }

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
    if (property == "writeText") {
      // (target, eventCount, text | null, start, end, endComposing, deferred) → 1 applied (or
      // posted), 0 refused, -1 no such input. See TextInputs.
      return jsi::Function::createFromHostFunction(
          rt, name, 7, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 7) {
              throw jsi::JSError(rt, "writeText(target, eventCount, text, start, end, endComposing, deferred): expected seven arguments");
            }
            auto &target = *args[0].asObject(rt).getHostObject<Target>(rt);
            auto eventCount = static_cast<int>(args[1].asNumber());
            std::optional<std::string> text;
            if (args[2].isString()) {
              text = args[2].asString(rt).utf8(rt);
            }
            auto start = static_cast<int>(args[3].asNumber());
            auto end = static_cast<int>(args[4].asNumber());
            if (!TextInputs::available()) {
              state->command(
                  target,
                  "setTextAndSelection",
                  folly::dynamic::array(eventCount, text ? folly::dynamic(*text) : folly::dynamic(nullptr), start, end));
              return jsi::Value(1);
            }
            return jsi::Value(TextInputs::write(target.tag, eventCount, text, start, end, args[5].getBool(), args[6].getBool()));
          });
    }
    if (property == "composing") {
      // (target) → [start, end] of the keyboard's word in progress, or null.
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) -> jsi::Value {
            if (count < 1 || !TextInputs::available()) {
              return jsi::Value::null();
            }
            auto range = TextInputs::composing(args[0].asObject(rt).getHostObject<Target>(rt)->tag);
            if (!range) {
              return jsi::Value::null();
            }
            return jsi::Array::createWithElements(rt, range->first, range->second);
          });
    }
    if (property == "textBusy") {
      // (target) → whether a write to it is posted or running: its selection events are the write's.
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 1 || !TextInputs::available()) {
              return jsi::Value(false);
            }
            return jsi::Value(TextInputs::busy(args[0].asObject(rt).getHostObject<Target>(rt)->tag));
          });
    }
    if (property == "editsOwned") {
      // Whether text inputs run their controller before an edit applies (core's SolidEditText).
      return jsi::Value(TextInputs::owned());
    }
    if (property == "textNative") {
      // Whether writes apply on the main thread now, with a known result (core's Android library is linked).
      return jsi::Value(TextInputs::available());
    }
    if (property == "measure") {
      // A node's layout in its surface's current tree (`measure` in a worklet): RN's own
      // `measure` (dom::measure), on whatever thread the UI runtime runs on. The tree includes
      // the UI thread's commits, so animated layout and transforms show.
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 1 || !args[0].isObject()) {
              return jsi::Value::null();
            }
            auto target = args[0].asObject(rt).getHostObject<Target>(rt);
            return state->measure(rt, *target);
          });
    }
    if (property == "command") {
      return jsi::Function::createFromHostFunction(
          rt, name, 3, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count < 3) {
              throw jsi::JSError(rt, "command(target, name, args): expected three arguments");
            }
            state->command(
                *args[0].asObject(rt).getHostObject<Target>(rt),
                args[1].asString(rt).utf8(rt),
                jsi::dynamicFromValue(rt, args[2]));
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
    if (property == "takeDecide") {
      return jsi::Function::createFromHostFunction(
          rt, name, 0, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *, size_t) {
            return state->takeDecide(rt);
          });
    }
    if (property == "setDecision") {
      return jsi::Function::createFromHostFunction(
          rt, name, 1, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
            if (count > 0) {
              state->setDecision(rt, args[0]);
            } else {
              state->setDecision(rt, jsi::Value::null());
            }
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
        rt, name, 1, [state = state_](jsi::Runtime &rt, const jsi::Value &, const jsi::Value *args, size_t count) {
          if (count < 1) {
            throw jsi::JSError(rt, "apply(updates): expected one argument");
          }
          state->apply(rt, args[0].asObject(rt).asArray(rt));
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
     * A text input's `setTextAndSelection` command, from the UI thread. `UIManager::dispatchCommand`
     * would go through the JS thread's runtime scheduler (it runs at the end of a JS task), so
     * this hands it to the scheduler's delegate directly, as the scheduler would: on Android,
     * `FabricUIManager.dispatchCommand` (any thread), which queues it for the next frame's
     * mount, before that frame is drawn.
     */
    void setText(const Target &target, int eventCount, const std::string &text, int start, int end) {
      command(target, "setTextAndSelection", folly::dynamic::array(eventCount, text, start, end));
    }

    /** Any view command from the UI thread (`scrollTo` in a worklet), the way `setText` sends one. */
    void command(const Target &target, const std::string &name, const folly::dynamic &args) {
      auto node = currentNode(target);
      auto scheduler = dynamic_cast<Scheduler *>(uiManager->getDelegate());
      auto delegate = scheduler ? scheduler->getDelegate() : nullptr;
      if (!node || !delegate) {
        return;
      }
      delegate->schedulerDidDispatchCommand(ShadowView(*node), name, args);
    }

    /**
     * `{x, y, width, height, pageX, pageY}` as RN's `measure` gives them (`dom::measure`, whose
     * header the prefab doesn't ship, so it's redone here), or null if the node isn't mounted.
     */
    jsi::Value measure(jsi::Runtime &rt, const Target &target) {
      struct Rect {
        double x, y, width, height, pageX, pageY;
      };
      std::optional<Rect> rect;
      uiManager->getShadowTreeRegistry().visit(target.family->getSurfaceId(), [&](const ShadowTree &tree) {
        auto root = tree.getCurrentRevision().rootShadowNode;
        auto ancestors = target.family->getAncestors(*root);
        if (ancestors.empty()) {
          return;
        }
        auto &[parent, index] = ancestors.back();
        auto node = parent.get().getChildren().at(index);
        auto layoutable = dynamic_cast<const LayoutableShadowNode *>(node.get());
        auto layoutableRoot = dynamic_cast<const LayoutableShadowNode *>(root.get());
        if (!layoutable || !layoutableRoot) {
          return;
        }
        auto metrics = LayoutableShadowNode::computeLayoutMetricsFromRoot(
            *target.family, *layoutableRoot, {.includeTransform = true, .includeViewportOffset = false});
        if (metrics == EmptyLayoutMetrics) {
          return;
        }
        auto origin = layoutable->getLayoutMetrics().frame.origin;
        rect = Rect{
            origin.x,
            origin.y,
            metrics.frame.size.width,
            metrics.frame.size.height,
            metrics.frame.origin.x,
            metrics.frame.origin.y};
      });
      if (!rect) {
        return jsi::Value::null();
      }
      jsi::Object out(rt);
      out.setProperty(rt, "x", rect->x);
      out.setProperty(rt, "y", rect->y);
      out.setProperty(rt, "width", rect->width);
      out.setProperty(rt, "height", rect->height);
      out.setProperty(rt, "pageX", rect->pageX);
      out.setProperty(rt, "pageY", rect->pageY);
      return out;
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

    // Edits decided before they're applied (TextInputs::DecideRequest), on the main thread:
    // the request waits here while the dispatcher runs, which takes it and sets the decision.
    std::optional<TextInputs::DecideRequest> decideRequest;
    std::optional<TextInputs::Decision> decision;

    std::optional<TextInputs::Decision> decide(TextInputs::DecideRequest request) {
      decideRequest = std::move(request);
      decision.reset();
      worklets::runSyncOnRuntime(uiRuntime, dispatcher);
      decideRequest.reset();
      auto out = std::move(decision);
      decision.reset();
      return out;
    }

    /** On the UI runtime, from the dispatcher: the edit to decide, or undefined. */
    jsi::Value takeDecide(jsi::Runtime &rt) {
      if (!decideRequest) {
        return jsi::Value::undefined();
      }
      auto request = std::move(*decideRequest);
      decideRequest.reset();
      jsi::Object out(rt);
      out.setProperty(rt, "tag", request.tag);
      out.setProperty(rt, "prev", TextInputs::stateObject(rt, request.prevText, request.prev));
      out.setProperty(rt, "next", TextInputs::stateObject(rt, request.nextText, request.next));
      if (request.edit[0] >= 0) {
        jsi::Object edit(rt);
        edit.setProperty(rt, "start", request.edit[0]);
        edit.setProperty(rt, "end", request.edit[1]);
        edit.setProperty(rt, "text", jsi::String::createFromUtf8(rt, request.editText));
        out.setProperty(rt, "edit", edit);
      } else {
        out.setProperty(rt, "edit", jsi::Value::null());
      }
      out.setProperty(rt, "source", jsi::String::createFromUtf8(rt, request.source));
      return out;
    }

    /** On the UI runtime, from the dispatcher: `{ text, start, end }`, or null to apply as is. */
    void setDecision(jsi::Runtime &rt, const jsi::Value &value) {
      if (!value.isObject()) {
        decision.reset();
        return;
      }
      auto object = value.asObject(rt);
      decision = TextInputs::Decision{
          .text = object.getProperty(rt, "text").asString(rt).utf8(rt),
          .start = static_cast<int>(object.getProperty(rt, "start").asNumber()),
          .end = static_cast<int>(object.getProperty(rt, "end").asNumber())};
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

    /** One update per node (the graph sends one), all through one commit. */
    void apply(jsi::Runtime &rt, const jsi::Array &updates) {
      auto strongBackend = backend.lock();
      if (!strongBackend) {
        return;
      }
      AnimationMutations viaCommit;
      for (size_t i = 0, size = updates.size(rt); i < size; i++) {
        auto update = updates.getValueAtIndex(rt, i).asObject(rt).asArray(rt);
        auto target = update.getValueAtIndex(rt, 0).asObject(rt).getHostObject<Target>(rt);
        viaCommit.batch.push_back(mutation(*target, jsi::dynamicFromValue(rt, update.getValueAtIndex(rt, 1)), true));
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
        "@vipierozan99/solid-native-animated: React Native's AnimationBackend is off. Turn on the feature flags "
        "useSharedAnimatedBackend and cxxNativeAnimatedEnabled (docs/animated.md).");
  }
  auto uiRuntime = worklets::getWorkletRuntimeFromHolder(rt, uiRuntimeHolder);
  TextInputs::installDecider();
  auto serializableDispatcher = worklets::extractSerializable(
      rt,
      jsi::Value(rt, dispatcher),
      "@vipierozan99/solid-native-animated: createApplier's dispatcher must be a serializable worklet.",
      worklets::Serializable::ValueType::WorkletType);
  return jsi::Object::createFromHostObject(
      rt, std::make_shared<Applier>(std::move(backend), &uiManager, std::move(uiRuntime), std::move(serializableDispatcher)));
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
