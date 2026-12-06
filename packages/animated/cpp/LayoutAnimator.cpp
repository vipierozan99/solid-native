#include "LayoutAnimator.h"

#include <react/renderer/core/LayoutableShadowNode.h>
#include <react/renderer/mounting/ShadowTree.h>
#include <react/renderer/uimanager/UIManagerBinding.h>

#include <chrono>
#include <cmath>
#include <unordered_set>

namespace facebook::react {

namespace {

double nowMs() {
  return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

ShadowView withFrame(ShadowView view, const Rect &frame) {
  view.layoutMetrics.frame = frame;
  return view;
}

/** y at x = t on the curve (0,0) (x1,y1) (x2,y2) (1,1), as `cubicBezier` in src/animations.ts. */
double cubicBezier(double x1, double y1, double x2, double y2, double t) {
  if (t <= 0) {
    return 0;
  }
  if (t >= 1) {
    return 1;
  }
  const double ax = 3 * x1 - 3 * x2 + 1, bx = 3 * x2 - 6 * x1, cx = 3 * x1;
  const double ay = 3 * y1 - 3 * y2 + 1, by = 3 * y2 - 6 * y1, cy = 3 * y1;
  auto x = [&](double s) { return ((ax * s + bx) * s + cx) * s; };
  auto y = [&](double s) { return ((ay * s + by) * s + cy) * s; };
  double s = t;
  for (int i = 0; i < 8; i++) {
    double error = x(s) - t;
    if (std::abs(error) < 1e-6) {
      return y(s);
    }
    double slope = (3 * ax * s + 2 * bx) * s + cx;
    if (std::abs(slope) < 1e-6) {
      break;
    }
    s -= error / slope;
  }
  double lo = 0, hi = 1;
  s = t;
  for (int i = 0; i < 30; i++) {
    double value = x(s);
    if (std::abs(value - t) < 1e-6) {
      break;
    }
    (value < t ? lo : hi) = s;
    s = (lo + hi) / 2;
  }
  return y(s);
}

/** The node with `tag` in `root`'s tree and its parent, or nulls. */
std::pair<std::shared_ptr<const ShadowNode>, std::shared_ptr<const ShadowNode>> findWithParent(
    const std::shared_ptr<const ShadowNode> &root,
    Tag tag) {
  std::vector<std::pair<std::shared_ptr<const ShadowNode>, std::shared_ptr<const ShadowNode>>> stack{{root, nullptr}};
  while (!stack.empty()) {
    auto [node, parent] = std::move(stack.back());
    stack.pop_back();
    if (node->getTag() == tag) {
      return {node, parent};
    }
    for (const auto &child : node->getChildren()) {
      stack.emplace_back(child, node);
    }
  }
  return {nullptr, nullptr};
}

std::shared_ptr<const ShadowNode> findNode(const std::shared_ptr<const ShadowNode> &root, Tag tag) {
  return findWithParent(root, tag).first;
}

} // namespace

// Easing

double LayoutAnimator::Easing::operator()(double t) const {
  switch (kind) {
    case Kind::Linear:
      return t;
    case Kind::Quad:
      return t * t;
    case Kind::Cubic:
      return t * t * t;
    case Kind::Sin:
      return 1 - std::cos(t * M_PI / 2);
    case Kind::Circle:
      return 1 - std::sqrt(std::max(0.0, 1 - t * t));
    case Kind::Exp:
      return t == 0 ? 0 : std::pow(2, 10 * (t - 1));
    case Kind::Ease:
      return cubicBezier(0.25, 0.1, 0.25, 1, t);
    case Kind::Bezier:
      return cubicBezier(p[0], p[1], p[2], p[3], t);
    case Kind::In:
      return (*inner)(t);
    case Kind::Out:
      return 1 - (*inner)(1 - t);
    case Kind::InOut:
      return t < 0.5 ? (*inner)(t * 2) / 2 : 1 - (*inner)((1 - t) * 2) / 2;
  }
  return t;
}

std::shared_ptr<const LayoutAnimator::Easing> LayoutAnimator::Easing::parse(const folly::dynamic &d) {
  if (!d.isArray() || d.empty() || !d[0].isString()) {
    return nullptr;
  }
  auto name = d[0].asString();
  auto easing = std::make_shared<Easing>();
  static const std::unordered_map<std::string, Kind> simple{
      {"linear", Kind::Linear},
      {"quad", Kind::Quad},
      {"cubic", Kind::Cubic},
      {"sin", Kind::Sin},
      {"circle", Kind::Circle},
      {"exp", Kind::Exp},
      {"ease", Kind::Ease}};
  if (auto it = simple.find(name); it != simple.end()) {
    easing->kind = it->second;
    return easing;
  }
  if (name == "bezier" && d.size() == 5) {
    easing->kind = Kind::Bezier;
    for (int i = 0; i < 4; i++) {
      easing->p[i] = d[i + 1].asDouble();
    }
    return easing;
  }
  if ((name == "in" || name == "out" || name == "inOut") && d.size() == 2) {
    easing->inner = parse(d[1]);
    if (!easing->inner) {
      return nullptr;
    }
    easing->kind = name == "in" ? Kind::In : name == "out" ? Kind::Out : Kind::InOut;
    return easing;
  }
  return nullptr;
}

LayoutAnimator::Config LayoutAnimator::Config::parse(const folly::dynamic &c) {
  Config config;
  auto number = [&](const char *key, double &out) {
    if (auto it = c.find(key); it != c.items().end() && it->second.isNumber()) {
      out = it->second.asDouble();
    }
  };
  if (auto it = c.find("type"); it != c.items().end() && it->second.isString() && it->second.asString() == "spring") {
    config.kind = Kind::Spring;
  }
  number("duration", config.duration);
  number("delay", config.delay);
  number("mass", config.mass);
  number("stiffness", config.stiffness);
  number("damping", config.damping);
  number("restDisplacementThreshold", config.restDisplacementThreshold);
  number("restSpeedThreshold", config.restSpeedThreshold);
  if (auto it = c.find("overshootClamping"); it != c.items().end() && it->second.isBool()) {
    config.overshootClamping = it->second.asBool();
  }
  if (auto it = c.find("easing"); it != c.items().end()) {
    config.easing = Easing::parse(it->second);
  }
  if (auto it = c.find("mode"); it != c.items().end() && it->second.isString()) {
    config.positionOnly = it->second.asString() == "position";
  }
  return config;
}

// Channels: the timing and spring of src/graph.ts, for one number.

void LayoutAnimator::Channel::start(double fromValue, double toValue, double velocityNow) {
  from = value = fromValue;
  to = toValue;
  v0 = velocity = velocityNow;
  done = fromValue == toValue && velocityNow == 0;
}

void LayoutAnimator::Channel::step(const Config &config, double elapsed) {
  if (done) {
    return;
  }
  if (elapsed <= 0) {
    value = from;
    return;
  }
  if (config.kind == Config::Kind::Timing) {
    auto at = [&](double ms) {
      double linear = config.duration <= 0 ? 1 : std::min(1.0, ms / config.duration);
      double progress = linear >= 1                 ? 1
          : config.easing                           ? (*config.easing)(linear)
          : linear < 0.5                            ? 2 * linear * linear
                                                    : 1 - 2 * (1 - linear) * (1 - linear);
      return from + (to - from) * progress;
    };
    value = at(elapsed);
    velocity = (at(elapsed + 1) - value) * 1000;
    if (config.duration <= 0 || elapsed >= config.duration) {
      value = to;
      velocity = 0;
      done = true;
    }
    return;
  }
  double span = to - from;
  if (span == 0 && v0 == 0) {
    value = to;
    velocity = 0;
    done = true;
    return;
  }
  // Displacement from the target in value units: d(0) = -span, d'(0) = v0.
  double omega = std::sqrt(config.stiffness / config.mass);
  double zeta = config.damping / (2 * std::sqrt(config.stiffness * config.mass));
  double x0 = -span;
  auto displacement = [&](double t) {
    if (zeta < 1) {
      double omega1 = omega * std::sqrt(1 - zeta * zeta);
      return std::exp(-zeta * omega * t) * (x0 * std::cos(omega1 * t) + ((v0 + zeta * omega * x0) / omega1) * std::sin(omega1 * t));
    }
    if (zeta == 1) {
      return std::exp(-omega * t) * (x0 + (v0 + omega * x0) * t);
    }
    double root = std::sqrt(zeta * zeta - 1);
    double r1 = -omega * (zeta - root);
    double r2 = -omega * (zeta + root);
    double c2 = (v0 - r1 * x0) / (r2 - r1);
    return (x0 - c2) * std::exp(r1 * t) + c2 * std::exp(r2 * t);
  };
  double t = elapsed / 1000;
  double d = displacement(t);
  velocity = (displacement(t + 0.001) - d) / 0.001;
  value = to + d;
  bool atRest = std::abs(d) < config.restDisplacementThreshold && std::abs(velocity) < config.restSpeedThreshold;
  bool overshot = config.overshootClamping && span != 0 && (d / -span) <= 0;
  if (atRest || overshot) {
    value = to;
    velocity = 0;
    done = true;
  }
}

// Animations

void LayoutAnimator::begin(Animation &a, const Rect &from, const Rect &to, double now, bool fresh) const {
  a.start = now + (fresh ? a.config.delay : 0);
  const double f[4] = {from.origin.x, from.origin.y, from.size.width, from.size.height};
  const double t[4] = {to.origin.x, to.origin.y, to.size.width, to.size.height};
  for (int i = 0; i < 4; i++) {
    bool snap = a.config.positionOnly && i >= 2;
    // Timing restarts from rest; a spring keeps the velocity it has.
    double velocity = fresh || snap || a.config.kind == Config::Kind::Timing ? 0 : a.channels[i].velocity;
    a.channels[i].start(snap ? t[i] : f[i], t[i], velocity);
  }
}

Rect LayoutAnimator::frameAt(Animation &a, double now) const {
  for (auto &channel : a.channels) {
    channel.step(a.config, now - a.start);
  }
  return Rect{
      .origin = {.x = static_cast<Float>(a.channels[0].value), .y = static_cast<Float>(a.channels[1].value)},
      .size = {.width = static_cast<Float>(a.channels[2].value), .height = static_cast<Float>(a.channels[3].value)}};
}

std::optional<Point> LayoutAnimator::pageOrigin(SurfaceId surfaceId, Tag tag) const {
  std::optional<Point> origin;
  if (uiManager_ == nullptr) {
    return origin;
  }
  uiManager_->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
    auto root = tree.getCurrentRevision().rootShadowNode;
    auto node = findNode(root, tag);
    if (!node) {
      return;
    }
    // What `measure` gives as pageX/pageY (react/renderer/dom, not in Android's prefab).
    auto metrics = LayoutableShadowNode::computeLayoutMetricsFromRoot(
        node->getFamily(), *root, {.includeTransform = true, .includeViewportOffset = false});
    if (metrics == EmptyLayoutMetrics) {
      return;
    }
    Point point = metrics.frame.origin;
    // Where animating ancestors (and the node) are on screen, not where they're going.
    auto shift = [&](Tag t) {
      if (auto it = animations_.find(t); it != animations_.end()) {
        point.x += it->second.current.layoutMetrics.frame.origin.x - it->second.final.layoutMetrics.frame.origin.x;
        point.y += it->second.current.layoutMetrics.frame.origin.y - it->second.final.layoutMetrics.frame.origin.y;
      }
    };
    shift(tag);
    for (const auto &[parent, _] : node->getFamily().getAncestors(*root)) {
      shift(parent.get().getTag());
    }
    origin = point;
  });
  return origin;
}

bool LayoutAnimator::shouldOverridePullTransaction() const {
  return active_.load();
}

void LayoutAnimator::updateActive() const {
  active_.store(!configs_.empty() || !animations_.empty() || !sharedStarts_.empty());
}

std::optional<MountingTransaction> LayoutAnimator::pullTransaction(
    SurfaceId surfaceId,
    MountingTransaction::Number number,
    const TransactionTelemetry &telemetry,
    ShadowViewMutationList mutations) const {
  std::lock_guard lock(mutex_);
  auto now = nowMs();
  auto relevant = [&](Tag tag) { return configs_.contains(tag) || animations_.contains(tag); };

  if (!mutations.empty()) {
    // A moved view's Update carries its old frame; its Remove already carries the new one.
    std::unordered_map<Tag, Rect> updatedFrom;
    for (const auto &m : mutations) {
      if (m.type == ShadowViewMutation::Update && relevant(m.oldChildShadowView.tag)) {
        updatedFrom.try_emplace(m.oldChildShadowView.tag, m.oldChildShadowView.layoutMetrics.frame);
      }
    }
    struct Removed {
      Tag parentTag;
      Rect frame; // on screen, in the old parent's coordinates
    };
    std::unordered_map<Tag, Removed> removed;
    std::unordered_set<Tag> deleted;
    std::unordered_set<Tag> inserted;
    for (const auto &m : mutations) {
      if (m.type == ShadowViewMutation::Remove && relevant(m.oldChildShadowView.tag)) {
        auto tag = m.oldChildShadowView.tag;
        auto a = animations_.find(tag);
        auto u = updatedFrom.find(tag);
        removed[tag] = Removed{
            m.parentTag,
            a != animations_.end()     ? a->second.current.layoutMetrics.frame
                : u != updatedFrom.end() ? u->second
                                         : m.oldChildShadowView.layoutMetrics.frame};
      } else if (m.type == ShadowViewMutation::Delete) {
        deleted.insert(m.oldChildShadowView.tag);
      } else if (m.type == ShadowViewMutation::Insert) {
        inserted.insert(m.newChildShadowView.tag);
      }
    }
    // Where moved and shared views start from, in their new parent's coordinates.
    struct Start {
      Rect frame;
      std::optional<Config> config; // a shared transition's own
    };
    std::unordered_map<Tag, Start> starts;
    for (const auto &m : mutations) {
      if (m.type != ShadowViewMutation::Insert) {
        continue;
      }
      auto tag = m.newChildShadowView.tag;
      if (auto r = removed.find(tag); r != removed.end()) {
        auto from = r->second.frame;
        if (r->second.parentTag != m.parentTag) {
          auto oldOrigin = pageOrigin(surfaceId, r->second.parentTag);
          auto newOrigin = pageOrigin(surfaceId, m.parentTag);
          if (!oldOrigin || !newOrigin) {
            continue; // the old parent is gone: no way to know where it was; it snaps
          }
          from.origin.x += oldOrigin->x - newOrigin->x;
          from.origin.y += oldOrigin->y - newOrigin->y;
        }
        starts[tag] = Start{from, std::nullopt};
        stats_.moves++;
      } else if (auto s = sharedStarts_.find(tag); s != sharedStarts_.end()) {
        auto newOrigin = pageOrigin(surfaceId, m.parentTag);
        if (newOrigin) {
          auto from = s->second.first;
          from.origin.x -= newOrigin->x;
          from.origin.y -= newOrigin->y;
          starts[tag] = Start{from, s->second.second};
          stats_.shared++;
        }
        sharedStarts_.erase(s);
      }
    }

    for (auto &m : mutations) {
      if (m.type == ShadowViewMutation::Update) {
        auto tag = m.newChildShadowView.tag;
        if (!relevant(tag) && !starts.contains(tag)) {
          continue;
        }
        auto a = animations_.find(tag);
        if (auto s = starts.find(tag); s != starts.end()) {
          // Its Insert starts the animation; until then it stays where it is on screen.
          if (a != animations_.end()) {
            m.oldChildShadowView = a->second.current;
          }
          m.newChildShadowView = withFrame(m.newChildShadowView, s->second.frame);
          continue;
        }
        const auto &to = m.newChildShadowView.layoutMetrics.frame;
        if (a != animations_.end()) {
          auto &anim = a->second;
          anim.final = m.newChildShadowView;
          anim.parentTag = m.parentTag;
          const Rect target{
              .origin = {.x = static_cast<Float>(anim.channels[0].to), .y = static_cast<Float>(anim.channels[1].to)},
              .size = {.width = static_cast<Float>(anim.channels[2].to), .height = static_cast<Float>(anim.channels[3].to)}};
          if (to != target) {
            stats_.retargeted++;
            if (auto c = configs_.find(tag); c != configs_.end()) {
              anim.config = c->second;
            }
            begin(anim, anim.current.layoutMetrics.frame, to, now, false);
          }
          m.oldChildShadowView = anim.current;
          m.newChildShadowView = withFrame(m.newChildShadowView, anim.current.layoutMetrics.frame);
          anim.current = m.newChildShadowView;
        } else if (m.oldChildShadowView.layoutMetrics.frame != to) {
          stats_.started++;
          Animation anim{
              .surfaceId = surfaceId, .parentTag = m.parentTag, .final = m.newChildShadowView, .config = configs_.at(tag)};
          begin(anim, m.oldChildShadowView.layoutMetrics.frame, to, now, true);
          m.newChildShadowView = withFrame(m.newChildShadowView, m.oldChildShadowView.layoutMetrics.frame);
          anim.current = m.newChildShadowView;
          animations_.emplace(tag, std::move(anim));
        }
      } else if (m.type == ShadowViewMutation::Insert) {
        auto tag = m.newChildShadowView.tag;
        auto s = starts.find(tag);
        if (s == starts.end()) {
          continue;
        }
        const auto &to = m.newChildShadowView.layoutMetrics.frame;
        auto a = animations_.find(tag);
        auto config = s->second.config ? *s->second.config
            : configs_.contains(tag)   ? configs_.at(tag)
            : a != animations_.end()   ? a->second.config
                                       : Config{};
        if (a != animations_.end()) {
          auto &anim = a->second;
          anim.final = m.newChildShadowView;
          anim.parentTag = m.parentTag;
          anim.surfaceId = surfaceId;
          anim.config = config;
          begin(anim, s->second.frame, to, now, false);
        } else if (s->second.frame != to) {
          stats_.started++;
          Animation anim{.surfaceId = surfaceId, .parentTag = m.parentTag, .final = m.newChildShadowView, .config = config};
          begin(anim, s->second.frame, to, now, true);
          a = animations_.emplace(tag, std::move(anim)).first;
        } else {
          continue;
        }
        m.newChildShadowView = withFrame(m.newChildShadowView, s->second.frame);
        a->second.current = m.newChildShadowView;
      }
    }
    // A view deleted for good stops; its config stays (Solid may insert the node again).
    for (auto tag : deleted) {
      if (!inserted.contains(tag)) {
        animations_.erase(tag);
      }
    }
  }

  // Shared starts for views already mounted (a counterpart that went away; they fly back from
  // where it was). A view still to be inserted isn't in the tree yet: its start waits.
  for (auto it = sharedStarts_.begin(); it != sharedStarts_.end();) {
    auto tag = it->first;
    std::shared_ptr<const ShadowNode> node, parent;
    if (uiManager_ != nullptr) {
      uiManager_->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
        std::tie(node, parent) = findWithParent(tree.getCurrentRevision().rootShadowNode, tag);
      });
    }
    auto origin = parent ? pageOrigin(surfaceId, parent->getTag()) : std::nullopt;
    if (!node || !origin) {
      ++it;
      continue;
    }
    ShadowView view(*node);
    auto from = it->second.first;
    from.origin.x -= origin->x;
    from.origin.y -= origin->y;
    auto a = animations_.find(tag);
    auto onScreen = a != animations_.end() ? a->second.current : view;
    if (a == animations_.end()) {
      Animation anim{.surfaceId = surfaceId, .parentTag = parent->getTag(), .final = view, .config = it->second.second};
      a = animations_.emplace(tag, std::move(anim)).first;
      begin(a->second, from, view.layoutMetrics.frame, now, true);
      stats_.started++;
    } else {
      a->second.final = view;
      a->second.config = it->second.second;
      begin(a->second, from, view.layoutMetrics.frame, now, false);
    }
    a->second.current = withFrame(view, from);
    mutations.push_back(ShadowViewMutation::UpdateMutation(onScreen, a->second.current, parent->getTag()));
    stats_.shared++;
    it = sharedStarts_.erase(it);
  }

  // The frame: every animation on this surface moves on.
  for (auto it = animations_.begin(); it != animations_.end();) {
    auto &a = it->second;
    if (a.surfaceId != surfaceId) {
      ++it;
      continue;
    }
    auto frame = frameAt(a, now);
    if (frame != a.current.layoutMetrics.frame) {
      auto next = withFrame(a.final, frame);
      mutations.push_back(ShadowViewMutation::UpdateMutation(a.current, next, a.parentTag));
      a.current = next;
      stats_.frames++;
    }
    bool done = true;
    for (const auto &channel : a.channels) {
      done = done && channel.done;
    }
    if (done) {
      stats_.finished++;
      it = animations_.erase(it);
    } else {
      ++it;
    }
  }
  stats_.animating = animations_.size();
  if (!animations_.empty()) {
    ensureTicking();
  }
  updateActive();
  return MountingTransaction{surfaceId, number, std::move(mutations), telemetry};
}

void LayoutAnimator::ensureTicking() const {
  if (callbackId_) {
    return;
  }
  auto backend = backend_.lock();
  if (!backend) {
    return;
  }
  std::weak_ptr<LayoutAnimator> weak = std::const_pointer_cast<LayoutAnimator>(shared_from_this());
  callbackId_ = backend->start([weak](AnimationTimestamp) {
    if (auto self = weak.lock()) {
      self->tick();
    }
    return AnimationMutations{};
  });
}

void LayoutAnimator::tick() {
  std::unordered_set<SurfaceId> surfaces;
  {
    std::lock_guard lock(mutex_);
    for (const auto &[_, a] : animations_) {
      surfaces.insert(a.surfaceId);
    }
    if (surfaces.empty()) {
      if (callbackId_) {
        if (auto backend = backend_.lock()) {
          backend->stop(*callbackId_);
        }
        callbackId_.reset();
      }
      return;
    }
  }
  for (auto surfaceId : surfaces) {
    uiManager_->getShadowTreeRegistry().visit(surfaceId, [](const ShadowTree &tree) { tree.notifyDelegatesOfUpdates(); });
  }
}

void LayoutAnimator::configure(Tag tag, std::optional<Config> config) {
  std::lock_guard lock(mutex_);
  if (config) {
    configs_[tag] = *config;
  } else {
    configs_.erase(tag);
  }
  updateActive();
}

void LayoutAnimator::setSharedStart(Tag tag, Rect pageRect, Config config) {
  std::lock_guard lock(mutex_);
  sharedStarts_[tag] = {pageRect, config};
  updateActive();
}

LayoutAnimator::Stats LayoutAnimator::stats() const {
  std::lock_guard lock(mutex_);
  return stats_;
}

namespace {

struct Registration {
  std::mutex mutex;
  std::weak_ptr<UIManagerBinding> binding;
  std::shared_ptr<LayoutAnimator> animator;
};

/** Never destroyed: surfaces hold the delegate weakly, and may outlive a static's destructor. */
Registration &registration() {
  static auto *instance = new Registration();
  return *instance;
}

} // namespace

std::shared_ptr<LayoutAnimator> LayoutAnimator::forRuntime(jsi::Runtime &rt) {
  auto binding = UIManagerBinding::getBinding(rt);
  if (!binding) {
    return nullptr;
  }
  auto &r = registration();
  std::lock_guard lock(r.mutex);
  if (r.binding.lock() == binding && r.animator) {
    return r.animator;
  }
  // A new runtime (a reload): a new animator, on the new UIManager's surfaces.
  r.binding = binding;
  auto animator = std::make_shared<LayoutAnimator>();
  auto &uiManager = binding->getUIManager();
  animator->uiManager_ = &uiManager;
  animator->backend_ = uiManager.unstable_getAnimationBackend();
  std::weak_ptr<const MountingOverrideDelegate> weak = animator;
  uiManager.getShadowTreeRegistry().enumerate(
      [&](const ShadowTree &tree, bool & /*stop*/) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
  uiManager.addOnSurfaceStartCallback(
      [weak](const ShadowTree &tree) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
  r.animator = animator;
  return animator;
}

} // namespace facebook::react
