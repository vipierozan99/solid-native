#include "MountPipeline.h"

#include <glog/logging.h>
#include <react/renderer/core/LayoutableShadowNode.h>
#include <react/renderer/mounting/ShadowTree.h>
#include <react/renderer/uimanager/UIManagerBinding.h>

#include <chrono>

namespace facebook::react {

namespace {

double nowMs() {
  // The LayoutAnimator's clock, so their traces merge in order.
  return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

const ShadowNode *findNode(const ShadowNode &root, Tag tag) {
  std::vector<const ShadowNode *> stack{&root};
  while (!stack.empty()) {
    const auto *node = stack.back();
    stack.pop_back();
    if (node->getTag() == tag) {
      return node;
    }
    for (const auto &child : node->getChildren()) {
      stack.push_back(child.get());
    }
  }
  return nullptr;
}

} // namespace

bool MountPipeline::shouldOverridePullTransaction() const {
  // Always: a transaction may move a view across parents, and lifted views need every one.
  return true;
}

std::optional<MountingTransaction> MountPipeline::pullTransaction(
    SurfaceId surfaceId,
    MountingTransaction::Number number,
    const TransactionTelemetry &telemetry,
    ShadowViewMutationList mutations) const {
  std::lock_guard lock(mutex_);

  // 1. Moves across parents keep their native views.
  if (!mutations.empty()) {
    auto hoistedBefore = stats_.moves.hoisted;
    mutations = solidnative::keepMovedViews<FabricMutations>(std::move(mutations), &stats_.moves);
    if (stats_.moves.hoisted != hoistedBefore) {
      VLOG(1) << "SolidNative: hoisted " << (stats_.moves.hoisted - hoistedBefore) << " Remove(s) for a move across parents";
    }
    for (const auto &m : mutations) {
      if (m.type == ShadowViewMutation::Create && m.newChildShadowView.props &&
          m.newChildShadowView.props->nativeId == kOverlayNativeId) {
        overlays_[surfaceId] = m.newChildShadowView.tag;
      }
    }
  }

  // 2. The stages.
  MountStage::Requests requests;
  requests.nativeParent = [&lifts = lifts_[surfaceId]](Tag tag) { return lifts.nativeParent(tag); };
  std::vector<std::shared_ptr<const MountStage>> live;
  live.reserve(stages_.size());
  for (const auto &[_, weak] : stages_) {
    if (auto stage = weak.lock()) {
      stage->pull(surfaceId, mutations, requests);
      live.push_back(std::move(stage));
    }
  }

  // 3. The overlay. Every transaction goes through `lifts`, which keeps a copy of the native tree.
  auto &lifts = lifts_[surfaceId];
  auto ov = overlays_.find(surfaceId);
  if (ov == overlays_.end()) {
    lifts.observe(mutations);
  } else {
    Tag overlay = ov->second;
    auto origin = [&](Tag tag) -> std::optional<Point> {
      for (const auto &stage : live) {
        if (auto point = stage->pageOrigin(surfaceId, tag)) {
          return point;
        }
      }
      return pageOrigin(surfaceId, tag);
    };
    auto before = lifts.liftedCount();
    lifts.rewrite(
        mutations,
        overlay,
        requests,
        [&](Tag parentTag) -> std::optional<std::pair<double, double>> {
          auto parent = origin(parentTag);
          auto at = origin(overlay);
          if (!parent || !at) {
            return std::nullopt;
          }
          return std::pair<double, double>{parent->x - at->x, parent->y - at->y};
        },
        [&] {
          auto tag = nextPlaceholder_;
          nextPlaceholder_ += 10;
          return tag;
        },
        [&]() -> std::pair<double, double> {
          auto at = origin(overlay);
          return at ? std::pair<double, double>{-at->x, -at->y} : std::pair<double, double>{0, 0};
        }());
    stats_.lifted += lifts.liftedCount() - before;
  }
  if (tracing_) {
    traceOverlay(surfaceId);
  }

  return MountingTransaction{surfaceId, number, std::move(mutations), telemetry};
}

std::optional<Point> MountPipeline::pageOrigin(SurfaceId surfaceId, Tag tag) const {
  std::optional<Point> origin;
  if (uiManager_ == nullptr) {
    return origin;
  }
  uiManager_->getShadowTreeRegistry().visit(surfaceId, [&](const ShadowTree &tree) {
    auto root = tree.getCurrentRevision().rootShadowNode;
    const auto *node = findNode(*root, tag);
    if (node == nullptr) {
      return;
    }
    // What `measure` gives as pageX/pageY.
    auto metrics = LayoutableShadowNode::computeLayoutMetricsFromRoot(
        node->getFamily(), *root, {.includeTransform = true, .includeViewportOffset = false});
    if (metrics != EmptyLayoutMetrics) {
      origin = metrics.frame.origin;
    }
  });
  return origin;
}

MountPipeline::Stats MountPipeline::stats() const {
  std::lock_guard lock(mutex_);
  return stats_;
}

void MountPipeline::setTracing(bool on) {
  std::lock_guard lock(mutex_);
  tracing_ = on;
  trace_.clear();
  tracedOverlay_.clear();
}

std::vector<folly::dynamic> MountPipeline::takeTrace() {
  std::lock_guard lock(mutex_);
  return std::exchange(trace_, {});
}

void MountPipeline::traceOverlay(SurfaceId surfaceId) const {
  auto l = lifts_.find(surfaceId);
  if (l == lifts_.end() || trace_.size() >= 20000) {
    return;
  }
  const auto &children = l->second.overlayChildren();
  auto &last = tracedOverlay_[surfaceId];
  if (children == last) {
    return;
  }
  last = children;
  folly::dynamic list = folly::dynamic::array();
  for (auto tag : children) {
    list.push_back(tag);
  }
  folly::dynamic copies = folly::dynamic::object();
  for (auto [copy, tag] : l->second.keptCopies()) {
    copies[std::to_string(copy)] = tag;
  }
  trace_.push_back(folly::dynamic::object("type", "overlay")("time", nowMs())("surface", surfaceId)("children", std::move(list))(
      "copies", std::move(copies)));
}

void MountPipeline::setStage(const std::string &name, std::weak_ptr<const MountStage> stage) {
  std::lock_guard lock(mutex_);
  for (auto &[n, s] : stages_) {
    if (n == name) {
      s = std::move(stage);
      return;
    }
  }
  stages_.emplace_back(name, std::move(stage));
}

namespace {

/** Never destroyed: surfaces hold the pipeline weakly, and may outlive a static's destructor. */
std::shared_ptr<MountPipeline> &pipeline() {
  static auto *instance = new std::shared_ptr<MountPipeline>(std::make_shared<MountPipeline>());
  return *instance;
}

} // namespace

MountPipeline &MountPipeline::instance() {
  return *pipeline();
}

void MountPipeline::registerWith(jsi::Runtime &rt) {
  auto binding = UIManagerBinding::getBinding(rt);
  if (!binding) {
    return;
  }
  auto &self = instance();
  {
    std::lock_guard lock(self.mutex_);
    if (self.binding_.lock() == binding) {
      return;
    }
    // A new runtime (a reload): a new UIManager, new surfaces, new tags.
    self.binding_ = binding;
    self.uiManager_ = &binding->getUIManager();
    self.overlays_.clear();
    self.lifts_.clear();
  }
  std::weak_ptr<const MountingOverrideDelegate> weak = pipeline();
  auto &uiManager = binding->getUIManager();
  uiManager.getShadowTreeRegistry().enumerate(
      [&](const ShadowTree &tree, bool & /*stop*/) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
  uiManager.addOnSurfaceStartCallback(
      [weak](const ShadowTree &tree) { tree.getMountingCoordinator()->setMountingOverrideDelegate(weak); });
}

} // namespace facebook::react
