// Layout-transition spike, not product code (docs/layout-animations-research.md, open question 1).
// A MountingOverrideDelegate on each surface's MountingCoordinator, registered after React
// Native's own (NativeAnimated's, with cxxNativeAnimatedEnabled), that:
//   - logs the mutation stream it receives (to see whether it's clean next to RN's delegates and
//     the AnimationBackend's commits);
//   - animates the frame of watched views: an Update (or a same-transaction Remove+Insert, a
//     move) that changes a watched view's frame is mounted at the frame currently on screen, and
//     the AnimationBackend's frame callback then triggers a mount-only pull per frame
//     (ShadowTree::notifyDelegatesOfUpdates: no commit, no layout, no diff) in which the delegate
//     appends Update mutations with the interpolated frame. Reanimated's layout animations work
//     the same way (LayoutAnimationsProxy, addOngoingAnimations).
// Interpolation is a C++ ease-in-out over a fixed duration: the spike measures the mechanism,
// not the UI graph.
//
// JS: nativeModuleProxy.SolidLayoutSpike
//   install()                 registers the delegate on every running surface and starts the tick
//   watch(shadowNode, ms)     animates that view's frame changes over `ms`
//   trace(shadowNode)        logs every frame emitted for that view (logcat: "trace #tag t=... frame=...")
//   unwatchAll()
//   setLog(on)                logs every non-empty pull's mutations to logcat (tag SolidLayoutSpike)
//   stats() -> {...}, reset()
#include <android/log.h>
#include <unistd.h>

#include <chrono>
#include <functional>
#include <cmath>
#include <mutex>
#include <unordered_map>
#include <unordered_set>

#include <ReactCommon/TurboModule.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/core/LayoutableShadowNode.h>
#include <react/renderer/mounting/MountingOverrideDelegate.h>
#include <react/renderer/mounting/ShadowTree.h>
#include <react/renderer/uimanager/UIManager.h>
#include <react/renderer/uimanager/UIManagerBinding.h>
#include <react/renderer/uimanager/primitives.h>

#include "SolidLayoutSpike.h"

namespace facebook::react {

namespace {

constexpr const char *kTag = "SolidLayoutSpike";
using Clock = std::chrono::steady_clock;

double nowMs() {
  return std::chrono::duration<double, std::milli>(Clock::now().time_since_epoch()).count();
}

const char *threadName() {
  return gettid() == getpid() ? "main" : "other";
}

const char *typeName(ShadowViewMutation::Type type) {
  switch (type) {
    case ShadowViewMutation::Create:
      return "Create";
    case ShadowViewMutation::Delete:
      return "Delete";
    case ShadowViewMutation::Insert:
      return "Insert";
    case ShadowViewMutation::Remove:
      return "Remove";
    case ShadowViewMutation::Update:
      return "Update";
  }
  return "?";
}

Rect lerp(const Rect &a, const Rect &b, double t) {
  auto mix = [t](Float x, Float y) { return static_cast<Float>(x + (y - x) * t); };
  return Rect{
      .origin = {.x = mix(a.origin.x, b.origin.x), .y = mix(a.origin.y, b.origin.y)},
      .size = {.width = mix(a.size.width, b.size.width), .height = mix(a.size.height, b.size.height)}};
}

double easeInOut(double t) {
  return t < 0.5 ? 4 * t * t * t : 1 - std::pow(-2 * t + 2, 3) / 2;
}

ShadowView withFrame(ShadowView view, const Rect &frame) {
  view.layoutMetrics.frame = frame;
  return view;
}

struct Stat {
  uint64_t count = 0;
  double totalUs = 0;
  double maxUs = 0;
  void add(double us) {
    count++;
    totalUs += us;
    maxUs = std::max(maxUs, us);
  }
};

class Spike : public MountingOverrideDelegate {
 public:
  struct Animation {
    SurfaceId surfaceId;
    Tag parentTag;
    ShadowView current; // what's on screen
    ShadowView final; // the latest committed view
    Rect from;
    Rect to;
    double start;
    double duration;
  };

  bool shouldOverridePullTransaction() const override {
    return active_.load();
  }

  std::optional<MountingTransaction> pullTransaction(
      SurfaceId surfaceId,
      MountingTransaction::Number number,
      const TransactionTelemetry &telemetry,
      ShadowViewMutationList mutations) const override {
    auto begin = Clock::now();
    std::lock_guard lock(mutex_);
    auto empty = mutations.empty();
    if (log_ && !empty) {
      logMutations(surfaceId, number, mutations);
    }
    auto now = nowMs();

    if (!empty && !watched_.empty()) {
      // Moves: a Remove and an Insert of the same tag in one transaction: in the same native
      // parent, or in another one (then with a Delete and a Create of the tag too).
      struct Removed {
        Tag parentTag;
        Rect frame; // in the old parent's coordinates: what's on screen if it was animating
      };
      std::unordered_map<Tag, Removed> removed;
      std::unordered_set<Tag> deleted;
      std::unordered_set<Tag> created;
      // The diff's Remove of a moved view already carries its new frame; its Update, if it has
      // one, carries the old.
      std::unordered_map<Tag, Rect> updatedFrom;
      for (const auto &m : mutations) {
        if (m.type == ShadowViewMutation::Update) {
          updatedFrom.try_emplace(m.oldChildShadowView.tag, m.oldChildShadowView.layoutMetrics.frame);
        }
      }
      for (const auto &m : mutations) {
        if (m.type == ShadowViewMutation::Remove && watched_.contains(m.oldChildShadowView.tag)) {
          auto tag = m.oldChildShadowView.tag;
          auto it = animations_.find(tag);
          auto u = updatedFrom.find(tag);
          removed[tag] = Removed{
              m.parentTag,
              it != animations_.end()   ? it->second.current.layoutMetrics.frame
                  : u != updatedFrom.end() ? u->second
                                           : m.oldChildShadowView.layoutMetrics.frame};
        } else if (m.type == ShadowViewMutation::Delete) {
          deleted.insert(m.oldChildShadowView.tag);
        } else if (m.type == ShadowViewMutation::Create) {
          created.insert(m.newChildShadowView.tag);
        }
      }
      // A move across native parents starts from where it was on screen, in the new parent's
      // coordinates. The parents' positions come from the committed tree: a parent that is itself
      // animating is somewhere else on screen (not handled by the spike).
      std::unordered_map<Tag, Rect> movedFrom;
      for (const auto &m : mutations) {
        if (m.type != ShadowViewMutation::Insert) {
          continue;
        }
        auto r = removed.find(m.newChildShadowView.tag);
        if (r == removed.end()) {
          continue;
        }
        auto from = r->second.frame;
        if (r->second.parentTag != m.parentTag) {
          stats_.reparents++;
          auto oldOrigin = absoluteOrigin(surfaceId, r->second.parentTag);
          auto newOrigin = absoluteOrigin(surfaceId, m.parentTag);
          from.origin.x += oldOrigin.x - newOrigin.x;
          from.origin.y += oldOrigin.y - newOrigin.y;
          if (log_) {
            __android_log_print(
                ANDROID_LOG_INFO, kTag, "reparent #%d %d -> %d from (%.0f,%.0f)", m.newChildShadowView.tag, r->second.parentTag,
                m.parentTag, from.origin.x, from.origin.y);
          }
        }
        movedFrom[m.newChildShadowView.tag] = from;
      }
      for (auto &m : mutations) {
        if (m.type == ShadowViewMutation::Update) {
          auto tag = m.newChildShadowView.tag;
          if (!watched_.contains(tag)) {
            continue;
          }
          if (auto f = movedFrom.find(tag); f != movedFrom.end()) {
            // A moved view's Update (props, and the new frame): keep it where it is on screen;
            // its Insert below starts the animation.
            if (auto it = animations_.find(tag); it != animations_.end()) {
              m.oldChildShadowView = it->second.current;
            }
            m.newChildShadowView = withFrame(m.newChildShadowView, f->second);
            continue;
          }
          auto it = animations_.find(tag);
          if (it != animations_.end()) {
            auto &a = it->second;
            a.final = m.newChildShadowView;
            a.parentTag = m.parentTag;
            if (m.newChildShadowView.layoutMetrics.frame != a.to) {
              stats_.retargeted++;
              a.from = a.current.layoutMetrics.frame;
              a.to = m.newChildShadowView.layoutMetrics.frame;
              a.start = now;
            }
            m.oldChildShadowView = a.current;
            m.newChildShadowView = withFrame(m.newChildShadowView, a.current.layoutMetrics.frame);
            a.current = m.newChildShadowView;
          } else if (m.oldChildShadowView.layoutMetrics.frame != m.newChildShadowView.layoutMetrics.frame) {
            stats_.started++;
            auto from = m.oldChildShadowView.layoutMetrics.frame;
            Animation a{
                .surfaceId = surfaceId,
                .parentTag = m.parentTag,
                .current = withFrame(m.newChildShadowView, from),
                .final = m.newChildShadowView,
                .from = from,
                .to = m.newChildShadowView.layoutMetrics.frame,
                .start = now,
                .duration = watched_.at(tag)};
            m.newChildShadowView = a.current;
            animations_.emplace(tag, std::move(a));
          }
        } else if (m.type == ShadowViewMutation::Create) {
          // A view recreated in its new parent: created at the start frame too.
          auto f = movedFrom.find(m.newChildShadowView.tag);
          if (f != movedFrom.end()) {
            m.newChildShadowView = withFrame(m.newChildShadowView, f->second);
          }
        } else if (m.type == ShadowViewMutation::Insert) {
          auto tag = m.newChildShadowView.tag;
          auto f = movedFrom.find(tag);
          if (f == movedFrom.end()) {
            continue;
          }
          stats_.moves++;
          auto from = f->second;
          auto it = animations_.find(tag);
          if (it != animations_.end()) {
            auto &a = it->second;
            a.final = m.newChildShadowView;
            a.parentTag = m.parentTag;
            a.from = from;
            a.to = m.newChildShadowView.layoutMetrics.frame;
            a.start = now;
            m.newChildShadowView = withFrame(m.newChildShadowView, from);
            a.current = m.newChildShadowView;
          } else if (from != m.newChildShadowView.layoutMetrics.frame) {
            stats_.started++;
            Animation a{
                .surfaceId = surfaceId,
                .parentTag = m.parentTag,
                .current = withFrame(m.newChildShadowView, from),
                .final = m.newChildShadowView,
                .from = from,
                .to = m.newChildShadowView.layoutMetrics.frame,
                .start = now,
                .duration = watched_.at(tag)};
            m.newChildShadowView = a.current;
            animations_.emplace(tag, std::move(a));
          }
        }
      }
      for (auto tag : deleted) {
        if (!created.contains(tag)) {
          animations_.erase(tag);
        }
      }
    }

    // The frame: every animation on this surface moves on.
    for (auto it = animations_.begin(); it != animations_.end();) {
      auto &a = it->second;
      if (a.surfaceId != surfaceId) {
        ++it;
        continue;
      }
      auto t = std::min(1.0, (now - a.start) / a.duration);
      auto frame = t >= 1 ? a.to : lerp(a.from, a.to, easeInOut(t));
      if (frame != a.current.layoutMetrics.frame) {
        auto next = withFrame(a.final, frame);
        mutations.push_back(ShadowViewMutation::UpdateMutation(a.current, next, a.parentTag));
        if (traced_.contains(it->first)) {
          __android_log_print(
              ANDROID_LOG_INFO, kTag, "trace #%d t=%.1f frame=(%.1f,%.1f %.1fx%.1f)", it->first, now, frame.origin.x, frame.origin.y,
              frame.size.width, frame.size.height);
        }
        a.current = next;
        stats_.frameUpdates++;
      }
      if (t >= 1) {
        stats_.finished++;
        it = animations_.erase(it);
      } else {
        ++it;
      }
    }

    auto us = std::chrono::duration<double, std::micro>(Clock::now() - begin).count();
    (empty ? stats_.framePulls : stats_.commitPulls).add(us);
    return MountingTransaction{surfaceId, number, std::move(mutations), telemetry};
  }

  void logMutations(SurfaceId surfaceId, MountingTransaction::Number number, const ShadowViewMutationList &mutations) const {
    __android_log_print(
        ANDROID_LOG_INFO, kTag, "pull surface=%d n=%lld thread=%s mutations=%zu", surfaceId, static_cast<long long>(number), threadName(), mutations.size());
    for (const auto &m : mutations) {
      const auto &view = m.type == ShadowViewMutation::Delete || m.type == ShadowViewMutation::Remove ? m.oldChildShadowView
                                                                                                     : m.newChildShadowView;
      const auto &f = view.layoutMetrics.frame;
      if (m.type == ShadowViewMutation::Update) {
        const auto &o = m.oldChildShadowView.layoutMetrics.frame;
        __android_log_print(
            ANDROID_LOG_INFO,
            kTag,
            "  Update %s#%d parent=%d frame=(%.0f,%.0f %.0fx%.0f)->(%.0f,%.0f %.0fx%.0f) props=%s",
            view.componentName,
            view.tag,
            m.parentTag,
            o.origin.x, o.origin.y, o.size.width, o.size.height,
            f.origin.x, f.origin.y, f.size.width, f.size.height,
            m.oldChildShadowView.props == m.newChildShadowView.props ? "same" : "changed");
      } else {
        __android_log_print(
            ANDROID_LOG_INFO,
            kTag,
            "  %s %s#%d parent=%d index=%d frame=(%.0f,%.0f %.0fx%.0f)",
            typeName(m.type),
            view.componentName,
            view.tag,
            m.parentTag,
            m.index,
            f.origin.x, f.origin.y, f.size.width, f.size.height);
      }
    }
  }

  /** A node's origin in its surface's root coordinates, from the committed tree. */
  Point absoluteOrigin(SurfaceId surfaceId, Tag tag) const {
    Point origin{};
    if (uiManager == nullptr) {
      return origin;
    }
    uiManager->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
      auto root = tree.getCurrentRevision().rootShadowNode;
      if (root->getTag() == tag) {
        return;
      }
      std::function<std::shared_ptr<const ShadowNode>(const std::shared_ptr<const ShadowNode> &)> find =
          [&](const std::shared_ptr<const ShadowNode> &node) -> std::shared_ptr<const ShadowNode> {
        if (node->getTag() == tag) {
          return node;
        }
        for (const auto &child : node->getChildren()) {
          if (auto found = find(child)) {
            return found;
          }
        }
        return nullptr;
      };
      if (auto node = find(root)) {
        origin = LayoutableShadowNode::computeLayoutMetricsFromRoot(node->getFamily(), *root, {}).frame.origin;
      }
    });
    return origin;
  }

  void trace(Tag tag) {
    std::lock_guard lock(mutex_);
    traced_.insert(tag);
  }

  UIManager *uiManager = nullptr;

  // Called on the main thread by the AnimationBackend every frame.
  void tick(UIManager &uiManager) {
    std::unordered_set<SurfaceId> surfaces;
    {
      std::lock_guard lock(mutex_);
      for (const auto &[_, a] : animations_) {
        surfaces.insert(a.surfaceId);
      }
    }
    if (surfaces.empty()) {
      return;
    }
    auto begin = Clock::now();
    for (auto surfaceId : surfaces) {
      uiManager.getShadowTreeRegistry().visit(surfaceId, [](const ShadowTree &tree) { tree.notifyDelegatesOfUpdates(); });
    }
    auto us = std::chrono::duration<double, std::micro>(Clock::now() - begin).count();
    std::lock_guard lock(mutex_);
    stats_.ticks.add(us);
  }

  void watch(Tag tag, double ms) {
    std::lock_guard lock(mutex_);
    watched_[tag] = ms;
    updateActive();
  }

  void unwatchAll() {
    std::lock_guard lock(mutex_);
    watched_.clear();
    traced_.clear();
    animations_.clear();
    updateActive();
  }

  void setLog(bool on) {
    std::lock_guard lock(mutex_);
    log_ = on;
    updateActive();
  }

  jsi::Object stats(jsi::Runtime &rt) {
    std::lock_guard lock(mutex_);
    jsi::Object o(rt);
    auto put = [&](const char *name, const Stat &s) {
      jsi::Object v(rt);
      v.setProperty(rt, "count", static_cast<double>(s.count));
      v.setProperty(rt, "avgUs", s.count ? s.totalUs / s.count : 0);
      v.setProperty(rt, "maxUs", s.maxUs);
      o.setProperty(rt, name, v);
    };
    put("commitPulls", stats_.commitPulls);
    put("framePulls", stats_.framePulls);
    put("ticks", stats_.ticks);
    o.setProperty(rt, "started", static_cast<double>(stats_.started));
    o.setProperty(rt, "retargeted", static_cast<double>(stats_.retargeted));
    o.setProperty(rt, "moves", static_cast<double>(stats_.moves));
    o.setProperty(rt, "reparents", static_cast<double>(stats_.reparents));
    o.setProperty(rt, "finished", static_cast<double>(stats_.finished));
    o.setProperty(rt, "frameUpdates", static_cast<double>(stats_.frameUpdates));
    o.setProperty(rt, "animating", static_cast<double>(animations_.size()));
    o.setProperty(rt, "watched", static_cast<double>(watched_.size()));
    return o;
  }

  void reset() {
    std::lock_guard lock(mutex_);
    stats_ = {};
  }

  std::unordered_set<SurfaceId> registered;
  std::optional<CallbackId> callbackId;

 private:
  void updateActive() {
    active_.store(log_ || !watched_.empty());
  }

  struct Stats {
    Stat commitPulls, framePulls, ticks;
    uint64_t started = 0, retargeted = 0, moves = 0, reparents = 0, finished = 0, frameUpdates = 0;
  };

  mutable std::mutex mutex_;
  mutable std::unordered_map<Tag, Animation> animations_;
  mutable Stats stats_;
  std::unordered_map<Tag, double> watched_;
  std::unordered_set<Tag> traced_;
  bool log_ = false;
  std::atomic<bool> active_{false};
};

std::shared_ptr<Spike> &spike() {
  static auto instance = std::make_shared<Spike>();
  return instance;
}

jsi::Value install(jsi::Runtime &rt, TurboModule &, const jsi::Value *, size_t) {
  auto &uiManager = UIManagerBinding::getBinding(rt)->getUIManager();
  auto s = spike();
  s->uiManager = &uiManager;
  auto count = 0;
  uiManager.getShadowTreeRegistry().enumerate([&](const ShadowTree &tree, bool &) {
    if (s->registered.insert(tree.getSurfaceId()).second) {
      tree.getMountingCoordinator()->setMountingOverrideDelegate(s);
      count++;
    }
  });
  if (!s->callbackId) {
    auto backend = uiManager.unstable_getAnimationBackend().lock();
    if (!backend) {
      throw jsi::JSError(rt, "SolidLayoutSpike: no AnimationBackend");
    }
    auto *ui = &uiManager;
    s->callbackId = backend->start([weak = std::weak_ptr<Spike>(s), ui](AnimationTimestamp) {
      if (auto strong = weak.lock()) {
        strong->tick(*ui);
      }
      return AnimationMutations{};
    });
  }
  __android_log_print(ANDROID_LOG_INFO, kTag, "installed on %d new surface(s)", count);
  return count;
}

jsi::Value watch(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, args[0]);
  spike()->watch(node->getTag(), args[1].asNumber());
  return node->getTag();
}

jsi::Value trace(jsi::Runtime &rt, TurboModule &, const jsi::Value *args, size_t) {
  auto node = Bridging<std::shared_ptr<const ShadowNode>>::fromJs(rt, args[0]);
  spike()->trace(node->getTag());
  return node->getTag();
}

jsi::Value unwatchAll(jsi::Runtime &, TurboModule &, const jsi::Value *, size_t) {
  spike()->unwatchAll();
  return jsi::Value::undefined();
}

jsi::Value setLog(jsi::Runtime &, TurboModule &, const jsi::Value *args, size_t) {
  spike()->setLog(args[0].getBool());
  return jsi::Value::undefined();
}

jsi::Value stats(jsi::Runtime &rt, TurboModule &, const jsi::Value *, size_t) {
  return spike()->stats(rt);
}

jsi::Value reset(jsi::Runtime &, TurboModule &, const jsi::Value *, size_t) {
  spike()->reset();
  return jsi::Value::undefined();
}

} // namespace

SolidLayoutSpike::SolidLayoutSpike(std::shared_ptr<CallInvoker> jsInvoker) : TurboModule(kModuleName, std::move(jsInvoker)) {
  methodMap_["install"] = MethodMetadata{0, install};
  methodMap_["watch"] = MethodMetadata{2, watch};
  methodMap_["trace"] = MethodMetadata{1, trace};
  methodMap_["unwatchAll"] = MethodMetadata{0, unwatchAll};
  methodMap_["setLog"] = MethodMetadata{1, setLog};
  methodMap_["stats"] = MethodMetadata{0, stats};
  methodMap_["reset"] = MethodMetadata{0, reset};
}

} // namespace facebook::react
