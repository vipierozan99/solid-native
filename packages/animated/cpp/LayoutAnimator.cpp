#include "LayoutAnimator.h"

#include <react/renderer/components/root/RootShadowNode.h>
#include <react/renderer/components/view/BaseViewProps.h>
#include <react/renderer/components/view/YogaStylableProps.h>
#include <react/renderer/graphics/Color.h>
#include <react/renderer/core/LayoutableShadowNode.h>
#include <react/renderer/core/PropsParserContext.h>
#include <react/renderer/core/RawEvent.h>
#include <react/renderer/mounting/ShadowTree.h>
#include <react/renderer/uimanager/UIManagerBinding.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <utility>
#include <unordered_set>

namespace facebook::react {

namespace {

/**
 * Set while a reflow frame commits (and so mounts: its commits mount synchronously, on this
 * thread). Frames that commit changes are layout following the reflow, not new targets.
 */
thread_local bool followingReflow = false;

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
  if (auto it = c.find("overlay"); it != c.items().end() && it->second.isBool()) {
    config.overlay = it->second.asBool();
  }
  if (auto it = c.find("progress"); it != c.items().end() && it->second.isNumber()) {
    config.progress = static_cast<int>(it->second.asDouble());
  }
  if (auto it = c.find("crossfade"); it != c.items().end() && it->second.isBool()) {
    config.crossfade = it->second.asBool();
  }
  if (auto it = c.find("mode"); it != c.items().end() && it->second.isString()) {
    config.reflow = it->second.asString() == "reflow";
    config.positionOnly = config.reflow || it->second.asString() == "position";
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

void LayoutAnimator::Channel::track(double progress) {
  if (done) {
    return;
  }
  velocity = 0;
  if (progress >= 1) {
    value = to;
    done = true;
    return;
  }
  value = from + (to - from) * progress;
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
  // Driven by progress: a new target keeps the view where it is at the current progress, so
  // `from` is where it would have started for that.
  if (fresh) {
    a.armedAt = progressSeqOf(a.config.progress);
  }
  double progress = a.config.progress >= 0 && !fresh ? progressOf(a.config, a.armedAt) : 0;
  for (int i = 0; i < 4; i++) {
    bool snap = a.config.positionOnly && i >= 2;
    // Timing restarts from rest; a spring keeps the velocity it has.
    double velocity = fresh || snap || a.config.kind == Config::Kind::Timing || a.config.progress >= 0 ? 0 : a.channels[i].velocity;
    double from = progress > 0 && progress < 1 ? (f[i] - t[i] * progress) / (1 - progress) : f[i];
    a.channels[i].start(snap ? t[i] : from, t[i], velocity);
  }
}

uint64_t LayoutAnimator::progressSeqOf(int id) const {
  auto it = progress_.find(id);
  return it == progress_.end() ? 0 : it->second.second;
}

double LayoutAnimator::progressOf(const Config &config, uint64_t armedAt) const {
  auto it = progress_.find(config.progress);
  double p = it == progress_.end() || it->second.second <= armedAt ? 0 : std::clamp(it->second.first, 0.0, 1.0);
  return config.easing && p < 1 ? (*config.easing)(p) : p;
}

Rect LayoutAnimator::frameAt(Animation &a, double now) const {
  if (a.config.progress >= 0) {
    auto p = progressOf(a.config, a.armedAt);
    for (auto &channel : a.channels) {
      channel.track(p);
    }
  } else {
    for (auto &channel : a.channels) {
      channel.step(a.config, now - a.start);
    }
  }
  return Rect{
      .origin = {.x = static_cast<Float>(a.channels[0].value), .y = static_cast<Float>(a.channels[1].value)},
      .size = {.width = static_cast<Float>(a.channels[2].value), .height = static_cast<Float>(a.channels[3].value)}};
}

std::optional<Point> LayoutAnimator::pageOrigin(SurfaceId surfaceId, Tag tag) const {
  std::lock_guard lock(mutex_);
  return originOf(surfaceId, tag);
}

std::optional<Point> LayoutAnimator::originOf(SurfaceId surfaceId, Tag tag, bool onScreen) const {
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
    if (!onScreen) {
      origin = point;
      return;
    }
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

void LayoutAnimator::setTransition(const std::shared_ptr<const ShadowNodeFamily> &family, const folly::dynamic &config) {
  std::lock_guard lock(mutex_);
  auto tag = family->getTag();
  if (config.isObject()) {
    auto parsed = Config::parse(config);
    configs_[tag] = parsed;
    families_[tag] = family;
    // Without the mode, the next React commit leaves the view its own size.
    if (parsed.reflow) {
      auto &reflow = reflows_[tag];
      reflow.config = parsed;
      reflow.family = family;
    } else {
      reflows_.erase(tag);
    }
  } else {
    configs_.erase(tag);
    reflows_.erase(tag);
    if (!sharedStarts_.contains(tag)) {
      families_.erase(tag);
    }
  }
  sweep();
}

std::optional<LayoutAnimator::Visual> LayoutAnimator::visualOf(const ShadowView &view) {
  if (!view.props || !view.traits.check(ShadowNodeTraits::Trait::ViewKind)) {
    return std::nullopt;
  }
  // static_cast, as RN does for views: RTTI doesn't match across the libraries.
  const auto &props = static_cast<const BaseViewProps &>(*view.props);
  Visual visual;
  visual.opacity = props.opacity;
  if (props.backgroundColor) {
    visual.color = colorComponentsFromColor(props.backgroundColor);
  }
  auto radii = props.resolveBorderMetrics(view.layoutMetrics).borderRadii;
  visual.radii[0] = radii.topLeft.horizontal;
  visual.radii[1] = radii.topRight.horizontal;
  visual.radii[2] = radii.bottomRight.horizontal;
  visual.radii[3] = radii.bottomLeft.horizontal;
  return visual;
}

ShadowView LayoutAnimator::settled(const ShadowView &view, const ComponentDescriptor &descriptor) const {
  // Android applies a view's raw props as an update (unless React Native accumulates them), and a
  // JS update's raw props are only what changed: a prop a flight set would stay as its last frame
  // left it. Each is set again from the view's typed props (its own value, or null: the default).
  if (uiManager_ == nullptr || !view.props || !view.traits.check(ShadowNodeTraits::Trait::ViewKind)) {
    return view;
  }
  const auto &props = static_cast<const BaseViewProps &>(*view.props);
  folly::dynamic raw = folly::dynamic::object();
  raw["opacity"] = props.opacity;
  if (props.backgroundColor) {
    auto c = colorComponentsFromColor(props.backgroundColor);
    auto byte = [](double v) { return static_cast<uint32_t>(std::lround(std::clamp(v, 0.0, 1.0) * 255)); };
    uint32_t argb = byte(c.alpha) << 24 | byte(c.red) << 16 | byte(c.green) << 8 | byte(c.blue);
    raw["backgroundColor"] = static_cast<int64_t>(static_cast<int32_t>(argb));
  } else {
    raw["backgroundColor"] = nullptr;
  }
  auto corner = [](const std::optional<ValueUnit> &v) -> folly::dynamic {
    if (!v || v->unit == UnitType::Undefined) {
      return nullptr;
    }
    if (v->unit == UnitType::Percent) {
      return std::to_string(v->value) + "%";
    }
    return v->value;
  };
  raw["borderTopLeftRadius"] = corner(props.borderRadii.topLeft);
  raw["borderTopRightRadius"] = corner(props.borderRadii.topRight);
  raw["borderBottomRightRadius"] = corner(props.borderRadii.bottomRight);
  raw["borderBottomLeftRadius"] = corner(props.borderRadii.bottomLeft);
  // A transform of its own is in its raw props if JS set it in the latest update; else it has
  // none (identity), or one this can't write back, left as it is.
  const auto *own = view.props->rawProps.isObject() ? view.props->rawProps.get_ptr("transform") : nullptr;
  if (own != nullptr) {
    raw["transform"] = *own;
  } else if (props.transform == Transform::Identity()) {
    raw["transform"] = nullptr;
  }
  return withRaw(view, std::move(raw), descriptor);
}

ShadowView LayoutAnimator::withRaw(const ShadowView &view, folly::dynamic raw, const ComponentDescriptor &descriptor) const {
  // Over the view's own raw props: unless React Native accumulates them
  // (enableAccumulatedUpdatesInRawPropsAndroid), a clone's raw props are only the ones given,
  // and Android creates a view from its raw props: one created with only these had no
  // background.
  folly::dynamic merged = view.props && view.props->rawProps.isObject() ? view.props->rawProps : folly::dynamic::object();
  merged.update(raw);
  PropsParserContext context{view.surfaceId, *uiManager_->getContextContainer()};
  ShadowView out = view;
  out.props = descriptor.cloneProps(context, view.props, RawProps(std::move(merged)));
  return out;
}

ShadowView LayoutAnimator::withVisual(
    const ShadowView &view, const Visual &from, const Visual &to, double t, const ComponentDescriptor &descriptor) const {
  t = std::clamp(t, 0.0, 1.0);
  auto lerp = [&](double a, double b) { return a + (b - a) * t; };
  folly::dynamic raw = folly::dynamic::object();
  if (from.opacity != to.opacity) {
    raw["opacity"] = lerp(from.opacity, to.opacity);
  }
  static const char *corners[4] = {"borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"};
  for (int i = 0; i < 4; i++) {
    if (from.radii[i] != to.radii[i]) {
      raw[corners[i]] = lerp(from.radii[i], to.radii[i]);
    }
  }
  if (from.color || to.color) {
    // No background on one side: the other's color, transparent.
    auto a = from.color.value_or(ColorComponents{to.color->red, to.color->green, to.color->blue, 0});
    auto b = to.color.value_or(ColorComponents{a.red, a.green, a.blue, 0});
    if (a.red != b.red || a.green != b.green || a.blue != b.blue || a.alpha != b.alpha) {
      auto byte = [](double v) { return static_cast<uint32_t>(std::lround(std::clamp(v, 0.0, 1.0) * 255)); };
      uint32_t argb = byte(lerp(a.alpha, b.alpha)) << 24 | byte(lerp(a.red, b.red)) << 16 | byte(lerp(a.green, b.green)) << 8 |
          byte(lerp(a.blue, b.blue));
      raw["backgroundColor"] = static_cast<int64_t>(static_cast<int32_t>(argb));
    }
  }
  if (raw.empty() || uiManager_ == nullptr) {
    return view;
  }
  return withRaw(view, std::move(raw), descriptor);
}

ShadowView LayoutAnimator::scaledTo(const ShadowView &view, const Rect &rect, double opacity, const ComponentDescriptor &descriptor) const {
  const auto &own = view.layoutMetrics.frame;
  double s = own.size.width > 0 ? rect.size.width / own.size.width : 1;
  // About the center (the default transform origin): its top left ends at the rect's.
  double tx = rect.origin.x + own.size.width * s / 2 - (own.origin.x + own.size.width / 2);
  double ty = rect.origin.y + own.size.height * s / 2 - (own.origin.y + own.size.height / 2);
  if (uiManager_ == nullptr) {
    return view;
  }
  folly::dynamic transform = folly::dynamic::array(
      folly::dynamic::object("translateX", tx), folly::dynamic::object("translateY", ty), folly::dynamic::object("scale", s));
  folly::dynamic raw = folly::dynamic::object("transform", std::move(transform))("opacity", std::clamp(opacity, 0.0, 1.0));
  return withRaw(view, std::move(raw), descriptor);
}

void LayoutAnimator::setSharedStart(
    const std::shared_ptr<const ShadowNodeFamily> &family,
    const folly::dynamic &start,
    const std::shared_ptr<const ShadowNodeFamily> &source) {
  std::lock_guard lock(mutex_);
  auto tag = family->getTag();
  auto number = [&](const char *key) { return static_cast<Float>(start.getDefault(key, 0).asDouble()); };
  Rect rect{.origin = {.x = number("x"), .y = number("y")}, .size = {.width = number("width"), .height = number("height")}};
  const auto *config = start.get_ptr("config");
  sharedStarts_[tag] = SharedStart{
      .rect = rect, .config = config != nullptr && config->isObject() ? Config::parse(*config) : Config{}, .source = source};
  families_[tag] = family;
  sweep();
}

void LayoutAnimator::sweep() {
  if (families_.size() < sweepAt_) {
    return;
  }
  for (auto it = families_.begin(); it != families_.end();) {
    if (it->second.expired()) {
      configs_.erase(it->first);
      sharedStarts_.erase(it->first);
      reflows_.erase(it->first);
      it = families_.erase(it);
    } else {
      ++it;
    }
  }
  sweepAt_ = std::max<size_t>(64, families_.size() * 2);
}

void LayoutAnimator::pull(SurfaceId surfaceId, ShadowViewMutationList &mutations, Requests &requests) const {
  std::lock_guard lock(mutex_);
  rearmReflows(mutations);
  if (mutations.empty() && animations_.empty() && sharedStarts_.empty()) {
    return;
  }
  Pass pass{.surfaceId = surfaceId, .now = nowMs(), .mutations = mutations, .requests = requests};
  // A screen pushed or popped (react-native-screens): shared flights starting now follow its
  // transition's progress, as one motion with it, instead of their own clocks.
  for (const auto &m : mutations) {
    const auto &view = m.type == ShadowViewMutation::Create ? m.newChildShadowView : m.oldChildShadowView;
    if ((m.type == ShadowViewMutation::Create || m.type == ShadowViewMutation::Delete) && view.componentName != nullptr &&
        std::strcmp(view.componentName, "RNSScreen") == 0) {
      pass.screenChange = true;
      break;
    }
  }
  if (!mutations.empty()) {
    rewriteTransaction(pass);
  }
  startMounted(pass);
  mutations.insert(mutations.end(), pass.appended.begin(), pass.appended.end());
  patchTransaction(pass);
  stepFrame(pass);
  reportEnds(pass);
}

void LayoutAnimator::rearmReflows(const ShadowViewMutationList &mutations) const {
  for (const auto &m : mutations) {
    if (m.type != ShadowViewMutation::Create) {
      continue;
    }
    auto c = configs_.find(m.newChildShadowView.tag);
    if (c != configs_.end() && c->second.reflow && !reflows_.contains(c->first)) {
      auto &reflow = reflows_[c->first];
      reflow.config = c->second;
      if (auto f = families_.find(c->first); f != families_.end()) {
        reflow.family = f->second.lock();
      }
    }
  }
}

std::unordered_map<Tag, LayoutAnimator::Start> LayoutAnimator::startsOf(Pass &pass) const {
  auto relevant = [&](Tag tag) { return configs_.contains(tag) || animations_.contains(tag); };
  // A moved view's Update carries its old frame; its Remove already carries the new one.
  std::unordered_map<Tag, Rect> updatedFrom;
  for (const auto &m : pass.mutations) {
    if (m.type == ShadowViewMutation::Update && relevant(m.oldChildShadowView.tag)) {
      updatedFrom.try_emplace(m.oldChildShadowView.tag, m.oldChildShadowView.layoutMetrics.frame);
    }
  }
  struct Removed {
    Tag parentTag;
    Rect frame; // on screen, in the old parent's coordinates
  };
  std::unordered_map<Tag, Removed> removed;
  for (const auto &m : pass.mutations) {
    if (m.type == ShadowViewMutation::Remove && relevant(m.oldChildShadowView.tag)) {
      auto tag = m.oldChildShadowView.tag;
      auto a = animations_.find(tag);
      auto u = updatedFrom.find(tag);
      removed[tag] = Removed{
          m.parentTag,
          a != animations_.end()     ? a->second.current.layoutMetrics.frame
              : u != updatedFrom.end() ? u->second
                                       : m.oldChildShadowView.layoutMetrics.frame};
    }
  }
  std::unordered_map<Tag, Start> starts;
  for (const auto &m : pass.mutations) {
    if (m.type != ShadowViewMutation::Insert) {
      continue;
    }
    auto tag = m.newChildShadowView.tag;
    if (auto r = removed.find(tag); r != removed.end()) {
      auto from = r->second.frame;
      if (r->second.parentTag != m.parentTag) {
        auto oldOrigin = originOf(pass.surfaceId, r->second.parentTag);
        auto newOrigin = originOf(pass.surfaceId, m.parentTag);
        if (!oldOrigin || !newOrigin) {
          continue; // the old parent is gone: no way to know where it was; it snaps
        }
        from.origin.x += oldOrigin->x - newOrigin->x;
        from.origin.y += oldOrigin->y - newOrigin->y;
      }
      starts[tag] = Start{from, std::nullopt, r->second.parentTag != m.parentTag};
      stats_.moves++;
    } else if (auto s = sharedStarts_.find(tag); s != sharedStarts_.end()) {
      if (auto newOrigin = originOf(pass.surfaceId, m.parentTag)) {
        auto from = s->second.rect;
        from.origin.x -= newOrigin->x;
        from.origin.y -= newOrigin->y;
        starts[tag] = Start{from, s->second.config, true, s->second.source.lock(), s->second.rect, *newOrigin};
        stats_.shared++;
      } else {
        // Nowhere to fly from: it appears where it is, and the view hidden for it shows again.
        pass.ended.push_back(tag);
      }
      sharedStarts_.erase(s);
    }
  }
  return starts;
}

void LayoutAnimator::rewriteTransaction(Pass &pass) const {
  auto starts = startsOf(pass);
  std::unordered_set<Tag> deleted;
  std::unordered_set<Tag> inserted;
  for (auto &m : pass.mutations) {
    if (m.type == ShadowViewMutation::Delete) {
      deleted.insert(m.oldChildShadowView.tag);
    } else if (m.type == ShadowViewMutation::Insert) {
      inserted.insert(m.newChildShadowView.tag);
      if (auto s = starts.find(m.newChildShadowView.tag); s != starts.end()) {
        arrive(pass, m, s->second);
      }
    } else if (m.type == ShadowViewMutation::Update) {
      auto tag = m.newChildShadowView.tag;
      if (auto s = starts.find(tag); s != starts.end()) {
        // Its Insert starts the animation; until then it stays where it is on screen.
        if (auto a = animations_.find(tag); a != animations_.end()) {
          m.oldChildShadowView = a->second.current;
        }
        m.newChildShadowView = withFrame(m.newChildShadowView, s->second.frame);
      } else if (configs_.contains(tag) || animations_.contains(tag)) {
        frameChanged(pass, m);
      }
    }
  }
  // A view deleted for good stops. Its config stays with its family: Solid may insert the node
  // again, and its view is created again with the same tag (`sweep` drops it once it's gone).
  for (auto tag : deleted) {
    if (inserted.contains(tag)) {
      continue;
    }
    if (auto a = animations_.find(tag); a != animations_.end()) {
      // Its crossfade's partner goes back (or, if kept, goes).
      dropPartner(pass, a->second);
      finish(pass, a, false);
    }
    reflows_.erase(tag);
  }
}

void LayoutAnimator::frameChanged(Pass &pass, ShadowViewMutation &m) const {
  auto tag = m.newChildShadowView.tag;
  auto a = animations_.find(tag);
  const auto &to = m.newChildShadowView.layoutMetrics.frame;
  if (followingReflow) {
    // Moved by a reflow frame: it follows (an animation shifts by as much), so it doesn't chase
    // a new target each frame.
    if (a != animations_.end()) {
      auto &anim = a->second;
      const auto &prev = anim.final.layoutMetrics.frame;
      const double d[4] = {
          to.origin.x - prev.origin.x, to.origin.y - prev.origin.y, to.size.width - prev.size.width, to.size.height - prev.size.height};
      for (int i = 0; i < 4; i++) {
        anim.channels[i].from += d[i];
        anim.channels[i].to += d[i];
        anim.channels[i].value += d[i];
      }
      anim.final = m.newChildShadowView;
      anim.parentTag = m.parentTag;
      const Rect shifted{
          .origin = {.x = static_cast<Float>(anim.channels[0].value), .y = static_cast<Float>(anim.channels[1].value)},
          .size = {.width = static_cast<Float>(anim.channels[2].value), .height = static_cast<Float>(anim.channels[3].value)}};
      m.oldChildShadowView = anim.current;
      m.newChildShadowView = withFrame(m.newChildShadowView, shifted);
      anim.current = m.newChildShadowView;
    }
    return;
  }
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
      traceStart(pass, tag, anim, true, anim.current.layoutMetrics.frame);
      begin(anim, anim.current.layoutMetrics.frame, to, pass.now, false);
    }
    m.oldChildShadowView = anim.current;
    m.newChildShadowView = withFrame(m.newChildShadowView, anim.current.layoutMetrics.frame);
    anim.current = m.newChildShadowView;
  } else if (m.oldChildShadowView.layoutMetrics.frame != to) {
    stats_.started++;
    Animation anim{.surfaceId = pass.surfaceId, .parentTag = m.parentTag, .final = m.newChildShadowView, .config = configs_.at(tag)};
    begin(anim, m.oldChildShadowView.layoutMetrics.frame, to, pass.now, true);
    m.newChildShadowView = withFrame(m.newChildShadowView, m.oldChildShadowView.layoutMetrics.frame);
    anim.current = m.newChildShadowView;
    traceStart(pass, tag, anim, false, m.oldChildShadowView.layoutMetrics.frame);
    animations_.emplace(tag, std::move(anim));
  }
}

void LayoutAnimator::arrive(Pass &pass, ShadowViewMutation &m, const Start &start) const {
  auto tag = m.newChildShadowView.tag;
  const auto &to = m.newChildShadowView.layoutMetrics.frame;
  auto a = animations_.find(tag);
  const bool retarget = a != animations_.end();
  auto config = start.config ? *start.config
      : configs_.contains(tag) ? configs_.at(tag)
      : a != animations_.end() ? a->second.config
                               : Config{};
  if (a != animations_.end()) {
    auto &anim = a->second;
    anim.final = m.newChildShadowView;
    anim.parentTag = m.parentTag;
    anim.surfaceId = pass.surfaceId;
    anim.config = config;
    if (start.config) {
      withScreen(pass, anim, tag);
    }
    begin(anim, start.frame, to, pass.now, false);
  } else if (start.frame != to) {
    stats_.started++;
    Animation anim{.surfaceId = pass.surfaceId, .parentTag = m.parentTag, .final = m.newChildShadowView, .config = config};
    if (start.config) {
      withScreen(pass, anim, tag);
    }
    begin(anim, start.frame, to, pass.now, true);
    a = animations_.emplace(tag, std::move(anim)).first;
  } else {
    // Already where it goes.
    if (start.config) {
      pass.ended.push_back(tag);
    }
    return;
  }
  auto &anim = a->second;
  anim.shared = anim.shared || start.config.has_value();
  m.newChildShadowView = dress(
      pass, anim, tag, start.source, start.source && config.crossfade && start.across, start.page, start.parentOrigin, m.newChildShadowView, start.frame);
  if (anim.partner || anim.morph) {
    pass.initial[tag] = m.newChildShadowView;
  }
  anim.current = m.newChildShadowView;
  if (start.across && config.overlay) {
    pass.requests.lift.insert(tag);
    anim.lifted = true;
  }
  traceStart(pass, tag, anim, retarget, start.frame);
}

ShadowView LayoutAnimator::dress(
    Pass &pass,
    Animation &anim,
    Tag tag,
    const std::shared_ptr<const ShadowNodeFamily> &source,
    bool crossfade,
    const Rect &page,
    Point parentOrigin,
    const ShadowView &base,
    const Rect &from) const {
  if (crossfade) {
    setCrossfade(pass, anim, tag, source, page, parentOrigin);
  } else {
    dropPartner(pass, anim);
  }
  if (anim.partner) {
    // At its own frame, scaled to where it starts, transparent.
    return scaledTo(base, from, 0, *anim.descriptor);
  }
  auto view = withFrame(base, from);
  setMorph(pass, anim, tag, source);
  if (anim.morph) {
    view = withVisual(view, anim.morph->first, anim.morph->second, 0, *anim.descriptor);
  }
  return view;
}

void LayoutAnimator::startMounted(Pass &pass) const {
  // A view still to be inserted isn't in the tree yet: its start waits.
  for (auto it = sharedStarts_.begin(); it != sharedStarts_.end();) {
    auto tag = it->first;
    std::shared_ptr<const ShadowNode> node, parent;
    if (uiManager_ != nullptr) {
      uiManager_->getShadowTreeRegistry().visit(pass.surfaceId, [&](const ShadowTree &tree) {
        std::tie(node, parent) = findWithParent(tree.getCurrentRevision().rootShadowNode, tag);
      });
    }
    // Native frames are relative to the native parent, which is an ancestor of the shadow
    // parent when Fabric flattens views that only lay out (a row with no background): the
    // view's frame there is its page origin less that parent's.
    auto parentTag = node && pass.requests.nativeParent ? pass.requests.nativeParent(tag) : std::nullopt;
    if (!parentTag && parent) {
      parentTag = parent->getTag();
    }
    auto origin = parentTag ? originOf(pass.surfaceId, *parentTag) : std::nullopt;
    auto at = node ? originOf(pass.surfaceId, tag, false) : std::nullopt;
    auto parentAt = parentTag ? originOf(pass.surfaceId, *parentTag, false) : std::nullopt;
    if (!node || !origin || !at || !parentAt) {
      ++it;
      continue;
    }
    ShadowView view(*node);
    view.layoutMetrics.frame.origin = {.x = at->x - parentAt->x, .y = at->y - parentAt->y};
    auto from = it->second.rect;
    from.origin.x -= origin->x;
    from.origin.y -= origin->y;
    auto a = animations_.find(tag);
    auto onScreen = a != animations_.end() ? a->second.current : view;
    const bool retarget = a != animations_.end();
    if (!retarget) {
      Animation anim{.surfaceId = pass.surfaceId, .parentTag = *parentTag, .final = view, .config = it->second.config};
      a = animations_.emplace(tag, std::move(anim)).first;
      withScreen(pass, a->second, tag);
      begin(a->second, from, view.layoutMetrics.frame, pass.now, true);
      stats_.started++;
    } else {
      a->second.final = view;
      a->second.config = it->second.config;
      withScreen(pass, a->second, tag);
      begin(a->second, from, view.layoutMetrics.frame, pass.now, false);
    }
    auto &anim = a->second;
    auto source = it->second.source.lock();
    anim.current = dress(pass, anim, tag, source, source && anim.config.crossfade, it->second.rect, *origin, view, from);
    // The counterpart it flies from, deleted in this transaction (a screen popped): native keeps
    // drawing it while the screen goes (react-native-screens keeps its views for the exit), and
    // JS can't change its props any more, so it's hidden here, before its Delete. A crossfade
    // keeps it in the overlay instead.
    if (auto gone = source && !anim.partner ? sourceView(pass, source->getTag()) : std::nullopt; gone && gone->deleted) {
      hideDeleted(pass, gone->view, source->getComponentDescriptor());
    }
    // It flies over everything, as an arriving view does: lifted from where it's mounted, before
    // this Update (which then goes to the overlay too).
    if (anim.config.overlay) {
      pass.requests.liftMounted.emplace_back(tag, onScreen);
      anim.lifted = true;
    }
    pass.mutations.push_back(ShadowViewMutation::UpdateMutation(onScreen, anim.current, *parentTag));
    stats_.shared++;
    anim.shared = true;
    traceStart(pass, tag, anim, retarget, from);
    it = sharedStarts_.erase(it);
  }
}

void LayoutAnimator::patchTransaction(Pass &pass) const {
  pass.mutations.insert(pass.mutations.begin(), pass.hides.begin(), pass.hides.end());
  // Fabric's Updates of a crossfade's partner (JS hiding it) keep it as it flies: what it
  // lands with changes.
  std::unordered_map<Tag, Animation::Partner *> partners;
  for (auto &[_, a] : animations_) {
    if (a.partner && !a.partner->kept) {
      partners[a.partner->tag] = &*a.partner;
    }
  }
  for (auto &m : pass.mutations) {
    if (m.type == ShadowViewMutation::Create) {
      if (auto i = pass.initial.find(m.newChildShadowView.tag); i != pass.initial.end()) {
        m.newChildShadowView.props = i->second.props;
      }
    } else if (m.type == ShadowViewMutation::Update && !partners.empty()) {
      if (auto p = partners.find(m.newChildShadowView.tag); p != partners.end()) {
        p->second->final.props = m.newChildShadowView.props;
        m.newChildShadowView = p->second->current;
      }
    }
  }
}

void LayoutAnimator::stepFrame(Pass &pass) const {
  auto &mutations = pass.mutations;
  auto now = pass.now;
  for (auto it = animations_.begin(); it != animations_.end();) {
    auto &a = it->second;
    if (a.surfaceId != pass.surfaceId) {
      ++it;
      continue;
    }
    if (a.awaitingScreen) {
      if (progressSeqOf(a.config.progress) > a.armedAt) {
        a.awaitingScreen.reset(); // the screen's transition began: it follows that
      } else if (now > a.awaitingScreen->deadline) {
        // No transition came (none configured, or it ran already): its own clock, from here.
        Rect at{
            .origin = {.x = static_cast<Float>(a.channels[0].value), .y = static_cast<Float>(a.channels[1].value)},
            .size = {.width = static_cast<Float>(a.channels[2].value), .height = static_cast<Float>(a.channels[3].value)}};
        Rect to{
            .origin = {.x = static_cast<Float>(a.channels[0].to), .y = static_cast<Float>(a.channels[1].to)},
            .size = {.width = static_cast<Float>(a.channels[2].to), .height = static_cast<Float>(a.channels[3].to)}};
        a.config = a.awaitingScreen->clock;
        a.awaitingScreen.reset();
        begin(a, at, to, now, false);
        if (a.morph || a.partner) {
          a.channels[4].start(a.channels[4].value, 1, 0);
        }
      }
    }
    auto frame = frameAt(a, now);
    bool done = true;
    for (const auto &channel : a.channels) {
      done = done && channel.done;
    }
    bool stepped = false;
    folly::dynamic partnerTrace = nullptr;
    if (a.partner && a.descriptor) {
      auto t = a.channels[4].value;
      auto next = done ? settled(a.final, *a.descriptor) : scaledTo(a.final, frame, a.opacity * t, *a.descriptor);
      mutations.push_back(ShadowViewMutation::UpdateMutation(a.current, next, a.parentTag));
      a.current = next;
      stats_.frames++;
      stepped = true;
      auto &p = a.partner;
      if (done && p->kept) {
        pass.requests.release.push_back(p->tag);
        if (tracing_) {
          trace(now, folly::dynamic::object("type", "end")("tag", p->tag)("partnerOf", it->first)("kept", true)("landed", false));
        }
      } else if (!pass.keptNow.contains(p->tag)) { // a kept copy starts as it was
        Rect r = frame;
        r.origin.x += p->toPartner.x;
        r.origin.y += p->toPartner.y;
        // Under this view, which fades in over it (the pipeline puts kept copies under what
        // it lifts): it stays as it is, so an identical view doesn't show through, and goes
        // in the last fifth (by then this one covers about 95% of it).
        auto under = std::clamp((1 - t) / 0.2, 0.0, 1.0);
        auto pn = done ? settled(p->final, *p->descriptor) : scaledTo(p->final, r, p->opacity * under, *p->descriptor);
        mutations.push_back(ShadowViewMutation::UpdateMutation(p->current, pn, p->parentTag));
        p->current = pn;
        if (tracing_) {
          partnerTrace = folly::dynamic::object("tag", p->tag)("kept", p->kept)(
              "rect", folly::dynamic::array(r.origin.x, r.origin.y, r.size.width, r.size.height))("view", traceView(pn));
        }
        if (done) {
          pass.requests.land.emplace_back(p->tag, pn);
          if (tracing_) {
            trace(now, folly::dynamic::object("type", "end")("tag", p->tag)("partnerOf", it->first)("kept", p->kept)("landed", true)("view", traceView(pn)));
          }
        }
      }
    } else if (a.morph) {
      // Its own props once it's there.
      auto next = done ? settled(a.final, *a.descriptor)
                       : withVisual(withFrame(a.final, frame), a.morph->first, a.morph->second, a.channels[4].value, *a.descriptor);
      mutations.push_back(ShadowViewMutation::UpdateMutation(a.current, next, a.parentTag));
      a.current = next;
      stats_.frames++;
      stepped = true;
    } else if (frame != a.current.layoutMetrics.frame) {
      auto next = withFrame(a.final, frame);
      mutations.push_back(ShadowViewMutation::UpdateMutation(a.current, next, a.parentTag));
      a.current = next;
      stats_.frames++;
      stepped = true;
    }
    if (stepped && tracing_) {
      folly::dynamic event = folly::dynamic::object("type", "frame")("tag", it->first)(
          "rect", folly::dynamic::array(frame.origin.x, frame.origin.y, frame.size.width, frame.size.height))("t", a.channels[4].value)(
          "view", traceView(a.current));
      if (!partnerTrace.isNull()) {
        event["partner"] = std::move(partnerTrace);
      }
      trace(now, std::move(event));
    }
    if (done) {
      stats_.finished++;
      it = finish(pass, it, true);
    } else {
      ++it;
    }
  }
  stats_.animating = animations_.size();
  if (!animations_.empty()) {
    ensureTicking();
  }
}

std::unordered_map<Tag, LayoutAnimator::Animation>::iterator LayoutAnimator::finish(
    Pass &pass, std::unordered_map<Tag, Animation>::iterator it, bool land) const {
  const auto &a = it->second;
  if (land && a.lifted) {
    pass.requests.land.emplace_back(it->first, a.partner || a.morph ? a.current : a.final);
  }
  if (tracing_) {
    trace(pass.now, folly::dynamic::object("type", "end")("tag", it->first)("shared", a.shared)("landed", land)("lifted", a.lifted)(
                        "view", traceView(land && (a.partner || a.morph) ? a.current : land ? a.final : a.current)));
  }
  if (a.shared) {
    pass.ended.push_back(it->first);
  }
  return animations_.erase(it);
}

void LayoutAnimator::reportEnds(Pass &pass) const {
  if (!onSharedEnd_) {
    return;
  }
  std::unordered_set<Tag> reported;
  for (auto tag : pass.ended) {
    if (!reported.insert(tag).second) {
      continue;
    }
    // A view that ended and started again in this pull is still flying.
    if (auto a = animations_.find(tag); a != animations_.end() && a->second.shared) {
      continue;
    }
    onSharedEnd_(tag);
  }
}

void LayoutAnimator::withScreen(const Pass &pass, Animation &anim, Tag tag) const {
  anim.awaitingScreen.reset();
  if (auto screen = pass.screenChange ? screenOf(pass.surfaceId, tag) : std::nullopt) {
    followScreen(anim, *screen, pass.now);
  }
}

void LayoutAnimator::hideDeleted(Pass &pass, const ShadowView &view, const ComponentDescriptor &descriptor) const {
  auto parent = pass.requests.nativeParent ? pass.requests.nativeParent(view.tag) : std::nullopt;
  auto visual = visualOf(view);
  if (parent && visual) {
    auto hidden = *visual;
    hidden.opacity = 0;
    pass.hides.push_back(ShadowViewMutation::UpdateMutation(view, withVisual(view, *visual, hidden, 1, descriptor), *parent));
  }
}

std::optional<LayoutAnimator::Source> LayoutAnimator::sourceView(const Pass &pass, Tag tag) const {
  // From its Update's or Delete's old view (JS may hide it in this commit), else from the tree.
  std::optional<Source> found;
  for (const auto &m : pass.mutations) {
    if (m.type == ShadowViewMutation::Update && m.oldChildShadowView.tag == tag && !found) {
      found = Source{m.oldChildShadowView};
    } else if (m.type == ShadowViewMutation::Delete && m.oldChildShadowView.tag == tag) {
      return Source{found ? found->view : m.oldChildShadowView, true};
    }
  }
  if (found || uiManager_ == nullptr) {
    return found;
  }
  uiManager_->getShadowTreeRegistry().visit(pass.surfaceId, [&](const ShadowTree &tree) {
    if (auto node = findNode(tree.getCurrentRevision().rootShadowNode, tag)) {
      found = Source{ShadowView(*node)};
    }
  });
  return found;
}

void LayoutAnimator::setMorph(Pass &pass, Animation &anim, Tag tag, const std::shared_ptr<const ShadowNodeFamily> &source) const {
  // From its counterpart's props to its own (opacity, background color, corner radii), on channel 4.
  anim.morph.reset();
  auto family = families_.contains(tag) ? families_.at(tag).lock() : nullptr;
  auto from = source ? sourceView(pass, source->getTag()) : std::nullopt;
  auto fromVisual = from ? visualOf(from->view) : std::nullopt;
  auto toVisual = visualOf(anim.final);
  if (!family || !fromVisual || !toVisual) {
    return;
  }
  anim.morph = std::pair<Visual, Visual>{*fromVisual, *toVisual};
  anim.descriptor = &family->getComponentDescriptor();
  anim.channels[4].start(0, 1, 0);
}

void LayoutAnimator::dropPartner(Pass &pass, Animation &anim) const {
  if (!anim.partner) {
    return;
  }
  auto &p = *anim.partner;
  if (p.kept) {
    pass.requests.release.push_back(p.tag);
  } else {
    auto back = settled(p.final, *p.descriptor);
    pass.appended.push_back(ShadowViewMutation::UpdateMutation(p.current, back, p.parentTag));
    pass.requests.land.emplace_back(p.tag, back);
  }
  anim.partner.reset();
}

void LayoutAnimator::setCrossfade(
    Pass &pass,
    Animation &anim,
    Tag tag,
    const std::shared_ptr<const ShadowNodeFamily> &source,
    const Rect &page,
    Point parentOrigin) const {
  // Its counterpart flies with it in the overlay, lifted from where it's mounted, or kept there
  // if Fabric deletes it now (a popped screen's).
  dropPartner(pass, anim);
  auto family = families_.contains(tag) ? families_.at(tag).lock() : nullptr;
  if (!anim.config.crossfade || !anim.config.overlay || !source || !family) {
    return;
  }
  auto from = sourceView(pass, source->getTag());
  if (!from) {
    return;
  }
  Animation::Partner p{.tag = source->getTag(), .descriptor = &source->getComponentDescriptor()};
  auto visual = visualOf(from->view);
  p.opacity = visual ? visual->opacity : 1;
  auto parentTag = pass.requests.nativeParent ? pass.requests.nativeParent(p.tag) : std::nullopt;
  if (from->deleted) {
    p.kept = true;
    p.parentTag = parentTag.value_or(-1);
    p.final = withFrame(from->view, page);
    p.current = p.final;
    p.toPartner = parentOrigin;
    pass.requests.keep.emplace_back(p.tag, p.final);
    pass.keptNow.insert(p.tag);
    hideDeleted(pass, from->view, *p.descriptor);
  } else {
    auto partnerOrigin = parentTag ? originOf(pass.surfaceId, *parentTag) : std::nullopt;
    if (!partnerOrigin) {
      return;
    }
    p.parentTag = *parentTag;
    Rect own = page;
    own.origin.x -= partnerOrigin->x;
    own.origin.y -= partnerOrigin->y;
    // It lands with its props as on the tree now (JS hides it until the flight's end).
    ShadowView latest = from->view;
    if (uiManager_ != nullptr) {
      uiManager_->getShadowTreeRegistry().visit(pass.surfaceId, [&](const ShadowTree &tree) {
        if (auto node = findNode(tree.getCurrentRevision().rootShadowNode, p.tag)) {
          latest = ShadowView(*node);
        }
      });
    }
    p.final = withFrame(latest, own);
    p.current = withFrame(from->view, own);
    p.toPartner = {parentOrigin.x - partnerOrigin->x, parentOrigin.y - partnerOrigin->y};
    pass.requests.liftMounted.emplace_back(p.tag, p.current);
  }
  anim.partner = p;
  anim.morph.reset();
  anim.descriptor = &family->getComponentDescriptor();
  auto own = visualOf(anim.final);
  anim.opacity = own ? own->opacity : 1;
  anim.channels[4].start(0, 1, 0);
}

void LayoutAnimator::setOnSharedEnd(std::function<void(Tag)> callback) {
  std::lock_guard lock(mutex_);
  onSharedEnd_ = std::move(callback);
}

std::optional<Tag> LayoutAnimator::screenOf(SurfaceId surfaceId, Tag tag) const {
  std::optional<Tag> screen;
  if (uiManager_ == nullptr) {
    return screen;
  }
  uiManager_->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
    auto root = tree.getCurrentRevision().rootShadowNode;
    auto node = findNode(root, tag);
    if (!node) {
      return;
    }
    auto ancestors = node->getFamily().getAncestors(*root);
    for (auto it = ancestors.rbegin(); it != ancestors.rend(); ++it) {
      if (std::strcmp(it->first.get().getComponentName(), "RNSScreen") == 0) {
        screen = it->first.get().getTag();
        return;
      }
    }
  });
  return screen;
}

void LayoutAnimator::followScreen(Animation &a, Tag screen, double now) const {
  // The screen's animation starts a frame or a few after the commit that pushes or pops it.
  a.awaitingScreen = Animation::AwaitingScreen{.deadline = now + 300, .clock = a.config};
  a.config.progress = kScreenProgress + screen;
  a.config.easing = nullptr; // as it comes: the screen's progress is eased already
  a.config.delay = 0;
  a.armedAt = progressSeqOf(a.config.progress);
}

void LayoutAnimator::listenToScreens(UIManager &uiManager) {
  std::weak_ptr<LayoutAnimator> weak = shared_from_this();
  screenListener_ = std::make_shared<const EventListener>([weak](const RawEvent &event) {
    if (event.type != "topTransitionProgress" || !event.eventPayload) {
      return false;
    }
    auto family = event.shadowNodeFamily.lock();
    auto progress = event.eventPayload->extractValue({"progress"});
    if (auto self = weak.lock(); self && family && progress) {
      self->setProgress(kScreenProgress + family->getTag(), *progress);
    }
    return false; // JS gets it too
  });
  uiManager.addEventListener(screenListener_);
}

void LayoutAnimator::setProgress(int id, double value) {
  std::lock_guard lock(mutex_);
  progress_[id] = {value, ++progressSeq_};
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
  std::unordered_map<SurfaceId, std::pair<std::unordered_set<std::shared_ptr<const ShadowNodeFamily>>, Pins>> reflowCommits;
  {
    std::lock_guard lock(mutex_);
    for (const auto &[_, a] : animations_) {
      surfaces.insert(a.surfaceId);
    }
    auto now = nowMs();
    for (auto &[tag, r] : reflows_) {
      if (!r.animating || !r.family) {
        continue;
      }
      if (r.config.progress >= 0) {
        auto p = progressOf(r.config, r.armedAt);
        for (auto &channel : r.size) {
          channel.track(p);
        }
      } else {
        for (auto &channel : r.size) {
          channel.step(r.config, now - r.start);
        }
      }
      Pin pin;
      r.animating = pinFor(r, pin);
      // Unchanged (progress that didn't move): no commit.
      if (r.animating && pin.size[0] == r.last[0] && pin.size[1] == r.last[1]) {
        continue;
      }
      r.last[0] = pin.size[0];
      r.last[1] = pin.size[1];
      auto &[families, pins] = reflowCommits[r.family->getSurfaceId()];
      families.insert(r.family);
      pins.emplace(tag, std::move(pin));
      stats_.reflowFrames++;
    }
    if (surfaces.empty() && reflowCommits.empty()) {
      if (callbackId_) {
        if (auto backend = backend_.lock()) {
          backend->stop(*callbackId_);
        }
        callbackId_.reset();
      }
      return;
    }
  }
  // Unlocked: the commit mounts, and pulls this delegate.
  for (auto &[surfaceId, update] : reflowCommits) {
    uiManager_->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
      followingReflow = true;
      tree.commit(
          [&](const RootShadowNode &old) { return applyPins(old, update.first, update.second); },
          {.enableStateReconciliation = false, .mountSynchronously = true, .source = ShadowTreeCommitSource::Unknown});
      followingReflow = false;
    });
    surfaces.erase(surfaceId);
  }
  for (auto surfaceId : surfaces) {
    uiManager_->getShadowTreeRegistry().visit(surfaceId, [](const ShadowTree &tree) { tree.notifyDelegatesOfUpdates(); });
  }
}

// Reflow

bool LayoutAnimator::pinFor(Reflow &r, Pin &pin) {
  pin.base = r.base;
  bool any = false;
  for (int i = 0; i < 2; i++) {
    if (!r.size[i].done) {
      pin.size[i] = static_cast<Float>(r.size[i].value);
      any = true;
    }
  }
  return any;
}

RootShadowNode::Unshared LayoutAnimator::applyPins(
    const RootShadowNode &root,
    const std::unordered_set<std::shared_ptr<const ShadowNodeFamily>> &families,
    const Pins &pins) {
  // The clones aren't JS's: with updateRuntimeShadowNodeReferencesOnCommit, a React commit points
  // JS's references at the nodes it commits, and React clones the next version of a view from its
  // reference. A pinned one would carry the pin into every later commit: the view's own size
  // would be the pin's, its `base` too, and it couldn't grow or shrink again.
  auto cloned = root.cloneMultiple(families, [&](const ShadowNode &node, const ShadowNodeFragment &fragment) {
    auto it = pins.find(node.getTag());
    if (it == pins.end() || !families.contains(node.getFamilyShared())) {
      return node.clone(
          {.props = ShadowNodeFragment::propsPlaceholder(), .children = fragment.children, .state = node.getState(), .runtimeShadowNodeReference = false});
    }
    const auto &pin = it->second;
    PropsParserContext context{node.getSurfaceId(), *node.getContextContainer()};
    // A copy of the props on the tree (with whatever the AnimationBackend put there), with the
    // size set: typed, so nothing goes to the view but the layout.
    auto props = node.getComponentDescriptor().cloneProps(context, node.getProps(), RawProps());
    // static_cast, as RN does for views: RTTI doesn't match across the libraries. Views only.
    bool yoga = node.getTraits().check(ShadowNodeTraits::Trait::ViewKind);
    const auto *stylable = yoga ? static_cast<const YogaStylableProps *>(props.get()) : nullptr;
    const auto *base = yoga && pin.base ? static_cast<const YogaStylableProps *>(pin.base.get()) : nullptr;
    if (stylable) {
      auto &style = const_cast<YogaStylableProps *>(stylable)->yogaStyle;
      const yoga::Dimension axes[2] = {yoga::Dimension::Width, yoga::Dimension::Height};
      for (int i = 0; i < 2; i++) {
        if (pin.size[i]) {
          auto points = yoga::StyleSizeLength::points(*pin.size[i]);
          style.setDimension(axes[i], points);
          style.setMinDimension(axes[i], points);
          style.setMaxDimension(axes[i], points);
        } else if (base) {
          style.setDimension(axes[i], base->yogaStyle.dimension(axes[i]));
          style.setMinDimension(axes[i], base->yogaStyle.minDimension(axes[i]));
          style.setMaxDimension(axes[i], base->yogaStyle.maxDimension(axes[i]));
        }
      }
    }
    return node.clone({.props = props, .children = fragment.children, .state = node.getState(), .runtimeShadowNodeReference = false});
  });
  return cloned ? std::static_pointer_cast<RootShadowNode>(cloned) : std::static_pointer_cast<RootShadowNode>(root.ShadowNode::clone({}));
}

namespace {

/** Finds the families of `missing`'s tags under `node`, removing each one found. */
void findFamilies(const ShadowNode &node, std::unordered_map<Tag, std::shared_ptr<const ShadowNodeFamily> *> &missing) {
  if (auto it = missing.find(node.getTag()); it != missing.end()) {
    *it->second = node.getFamilyShared();
    missing.erase(it);
  }
  for (const auto &child : node.getChildren()) {
    if (missing.empty()) {
      return;
    }
    findFamilies(*child, missing);
  }
}

const ShadowNode *findNode(const ShadowNodeFamily &family, const ShadowNode &root) {
  auto ancestors = family.getAncestors(root);
  if (ancestors.empty()) {
    return nullptr;
  }
  auto &[parent, index] = ancestors.back();
  return parent.get().getChildren().at(index).get();
}

} // namespace

RootShadowNode::Unshared LayoutAnimator::shadowTreeWillCommit(
    const ShadowTree &shadowTree,
    const RootShadowNode::Shared &oldRoot,
    const RootShadowNode::Unshared &newRoot,
    const ShadowTreeCommitOptions &options) noexcept {
  // Only React's commits come without the pins: the AnimationBackend's and ours start from the tree.
  if (options.source != ShadowTreeCommitSource::React && options.source != ShadowTreeCommitSource::ReactRevisionMerge) {
    return newRoot;
  }
  auto surfaceId = shadowTree.getSurfaceId();
  std::lock_guard lock(mutex_);
  if (reflows_.empty()) {
    return newRoot;
  }
  std::unordered_map<Tag, std::shared_ptr<const ShadowNodeFamily> *> missing;
  for (auto &[tag, r] : reflows_) {
    if (!r.family) {
      missing.emplace(tag, &r.family);
    }
  }
  if (!missing.empty()) {
    findFamilies(*newRoot, missing);
  }
  std::vector<std::pair<Tag, Reflow *>> here;
  for (auto &[tag, r] : reflows_) {
    if (r.family && r.family->getSurfaceId() == surfaceId) {
      here.emplace_back(tag, &r);
    }
  }
  if (here.empty()) {
    return newRoot;
  }
  // The sizes this commit gives: laid out on a copy, which Yoga clones nodes for as it goes,
  // leaving the tree being committed as it was.
  auto probe = std::static_pointer_cast<RootShadowNode>(newRoot->ShadowNode::clone({}));
  probe->layoutIfNeeded();
  auto now = nowMs();
  std::unordered_set<std::shared_ptr<const ShadowNodeFamily>> families;
  Pins pins;
  bool started = false;
  for (auto [tag, r] : here) {
    const auto *node = findNode(*r->family, *newRoot);
    if (!node) {
      r->animating = false;
      continue;
    }
    r->base = node->getProps();
    auto natural = LayoutableShadowNode::computeLayoutMetricsFromRoot(*r->family, *probe, {});
    if (natural == EmptyLayoutMetrics) {
      continue;
    }
    const double target[2] = {natural.frame.size.width, natural.frame.size.height};
    if (!r->animating) {
      auto mounted = LayoutableShadowNode::computeLayoutMetricsFromRoot(*r->family, *oldRoot, {});
      // Less than a pixel is layout's rounding (a view that moves can round to another size).
      const auto pixel = 1 / std::max<Float>(natural.pointScaleFactor, 1);
      if (mounted == EmptyLayoutMetrics ||
          (std::abs(mounted.frame.size.width - natural.frame.size.width) < pixel &&
           std::abs(mounted.frame.size.height - natural.frame.size.height) < pixel)) {
        continue;
      }
      const double from[2] = {mounted.frame.size.width, mounted.frame.size.height};
      for (int i = 0; i < 2; i++) {
        r->size[i].start(from[i], target[i], 0);
      }
      r->start = now + r->config.delay;
      r->armedAt = progressSeqOf(r->config.progress);
      r->animating = true;
      r->last[0] = r->last[1] = std::nullopt;
      stats_.reflows++;
      started = true;
    } else if (target[0] != r->size[0].to || target[1] != r->size[1].to) {
      // A new size while animating: from where it is, a spring with the speed it has.
      double progress = r->config.progress >= 0 ? progressOf(r->config, r->armedAt) : 0;
      for (int i = 0; i < 2; i++) {
        double velocity = r->config.kind == Config::Kind::Spring && r->config.progress < 0 ? r->size[i].velocity : 0;
        double value = r->size[i].value;
        double from = progress > 0 && progress < 1 ? (value - target[i] * progress) / (1 - progress) : value;
        r->size[i].start(from, target[i], velocity);
      }
      r->start = now;
      stats_.retargeted++;
    }
    Pin pin;
    if (!pinFor(*r, pin)) {
      r->animating = false;
      continue;
    }
    families.insert(r->family);
    pins.emplace(tag, std::move(pin));
  }
  if (started) {
    ensureTicking();
  }
  if (pins.empty()) {
    return newRoot;
  }
  return applyPins(*newRoot, families, pins);
}

LayoutAnimator::Stats LayoutAnimator::stats() const {
  std::lock_guard lock(mutex_);
  auto out = stats_;
  out.reflowing = std::count_if(reflows_.begin(), reflows_.end(), [](const auto &r) { return r.second.animating; });
  return out;
}

void LayoutAnimator::setTracing(bool on) {
  std::lock_guard lock(mutex_);
  tracing_ = on;
  if (!on) {
    trace_.clear();
  }
}

std::vector<folly::dynamic> LayoutAnimator::takeTrace() {
  std::lock_guard lock(mutex_);
  return std::exchange(trace_, {});
}

void LayoutAnimator::trace(double now, folly::dynamic event) const {
  // A test that forgets to take it doesn't grow it without end.
  constexpr size_t kCap = 20000;
  if (!tracing_ || trace_.size() >= kCap) {
    return;
  }
  event["time"] = now;
  trace_.push_back(std::move(event));
}

folly::dynamic LayoutAnimator::traceView(const ShadowView &view) {
  const auto &f = view.layoutMetrics.frame;
  folly::dynamic out = folly::dynamic::object("frame", folly::dynamic::array(f.origin.x, f.origin.y, f.size.width, f.size.height));
  if (view.props && view.traits.check(ShadowNodeTraits::Trait::ViewKind)) {
    const auto &props = static_cast<const BaseViewProps &>(*view.props);
    out["opacity"] = props.opacity;
    out["transformIdentity"] = props.transform == Transform::Identity();
    // What Android applies: raw props are an update, so a key that's absent keeps its last value.
    folly::dynamic raw = folly::dynamic::object();
    if (view.props->rawProps.isObject()) {
      for (const char *key : {"opacity", "transform"}) {
        if (const auto *value = view.props->rawProps.get_ptr(key)) {
          raw[key] = *value;
        }
      }
    }
    out["raw"] = std::move(raw);
  }
  return out;
}

void LayoutAnimator::traceStart(const Pass &pass, Tag tag, const Animation &anim, bool retarget, const Rect &from) const {
  if (!tracing_) {
    return;
  }
  const auto &to = anim.final.layoutMetrics.frame;
  folly::dynamic event = folly::dynamic::object("type", "start")("tag", tag)("surface", pass.surfaceId)("parent", anim.parentTag)(
      "shared", anim.shared)("lifted", anim.lifted)("retarget", retarget)(
      "kind", anim.partner ? "crossfade" : anim.morph ? "morph" : "frame")(
      "driver", anim.awaitingScreen ? "screen" : anim.config.progress >= kScreenProgress ? "screen" : anim.config.progress >= 0 ? "progress" : "clock")(
      "from", folly::dynamic::array(from.origin.x, from.origin.y, from.size.width, from.size.height))(
      "to", folly::dynamic::array(to.origin.x, to.origin.y, to.size.width, to.size.height));
  if (anim.partner) {
    event["partner"] = folly::dynamic::object("tag", anim.partner->tag)("kept", anim.partner->kept);
  }
  trace(pass.now, std::move(event));
}

namespace {

struct Registration {
  std::mutex mutex;
  std::weak_ptr<UIManagerBinding> binding;
  std::shared_ptr<LayoutAnimator> animator;
  std::vector<std::shared_ptr<LayoutAnimator>> retired;
};

/** Never destroyed: surfaces hold the delegate weakly, and may outlive a static's destructor. */
Registration &registration() {
  static auto *instance = new Registration();
  return *instance;
}

} // namespace

std::shared_ptr<LayoutAnimator> LayoutAnimator::current() {
  auto &r = registration();
  std::lock_guard lock(r.mutex);
  return r.animator;
}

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
  // The renderer has put the pipeline on the surfaces already; again is a no-op.
  MountPipeline::registerWith(rt);
  MountPipeline::instance().setStage("transitions", std::weak_ptr<const MountStage>(animator));
  uiManager.registerCommitHook(*animator);
  animator->listenToScreens(uiManager);
  // The old UIManager may still hold the previous animator as a commit hook.
  if (r.animator) {
    r.retired.push_back(std::move(r.animator));
  }
  r.animator = animator;
  return animator;
}

} // namespace facebook::react
