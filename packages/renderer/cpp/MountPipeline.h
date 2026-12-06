#pragma once

#include <functional>

#include <jsi/jsi.h>
#include <react/renderer/components/view/ViewShadowNode.h>
#include <react/renderer/mounting/MountingOverrideDelegate.h>
#include <react/renderer/uimanager/UIManager.h>

#include "MountRewrites.h"

#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace facebook::react {

/** MountRewrites.h's traits for Fabric's mutations. */
struct FabricMutations {
  using Mutation = ShadowViewMutation;
  using View = ShadowView;
  using Tag = facebook::react::Tag;

  static solidnative::MutationKind kind(const Mutation &m) {
    switch (m.type) {
      case ShadowViewMutation::Create:
        return solidnative::MutationKind::Create;
      case ShadowViewMutation::Delete:
        return solidnative::MutationKind::Delete;
      case ShadowViewMutation::Insert:
        return solidnative::MutationKind::Insert;
      case ShadowViewMutation::Remove:
        return solidnative::MutationKind::Remove;
      default:
        return solidnative::MutationKind::Update;
    }
  }
  static Tag parentTag(const Mutation &m) {
    return m.parentTag;
  }
  static int index(const Mutation &m) {
    return m.index;
  }
  static const View &oldView(const Mutation &m) {
    return m.oldChildShadowView;
  }
  static const View &newView(const Mutation &m) {
    return m.newChildShadowView;
  }
  static Tag tagOf(const View &view) {
    return view.tag;
  }
  static bool sameView(const View &a, const View &b) {
    return a == b;
  }
  static Mutation create(const View &view) {
    return ShadowViewMutation::CreateMutation(view);
  }
  static Mutation erase(const View &view) {
    return ShadowViewMutation::DeleteMutation(view);
  }
  static Mutation insert(Tag parent, const View &view, int index) {
    return ShadowViewMutation::InsertMutation(parent, view, index);
  }
  static Mutation remove(Tag parent, const View &view, int index) {
    return ShadowViewMutation::RemoveMutation(parent, view, index);
  }
  static Mutation update(const View &oldView, const View &newView, Tag parent) {
    return ShadowViewMutation::UpdateMutation(oldView, newView, parent);
  }
  static void setParentTag(Mutation &m, Tag parent) {
    m.parentTag = parent;
  }
  static void setNewView(Mutation &m, const View &view) {
    m.newChildShadowView = view;
  }
  /** A plain empty View: no props of its own, no events, no state, no size. */
  static View withTag(const View &view, Tag tag) {
    View copy = view;
    copy.tag = tag;
    return copy;
  }
  static View placeholder(const View &like, Tag tag) {
    View view = like;
    view.tag = tag;
    view.componentName = "View";
    view.props = ViewShadowNode::defaultSharedProps();
    view.eventEmitter = nullptr;
    view.state = nullptr;
    view.layoutMetrics.frame = Rect{};
    return view;
  }
  static View shifted(View view, double dx, double dy) {
    view.layoutMetrics.frame.origin.x += static_cast<Float>(dx);
    view.layoutMetrics.frame.origin.y += static_cast<Float>(dy);
    return view;
  }
};

/**
 * A step of the mount pipeline that another package adds (@solid-native/animated's layout
 * transitions). It sees every transaction after the reparenting rewrite, may change it, and asks
 * for views to be lifted into the overlay or landed back. It doesn't change the native tree's
 * shape itself: the pipeline does, after every stage has run.
 */
class MountStage {
 public:
  struct Requests {
    /** Views whose Insert in this transaction should fly in the overlay. */
    std::unordered_set<Tag> lift;
    /**
     * Views already mounted to fly in the overlay from now, with the view as it is on screen
     * (a shared counterpart flying back). The pipeline knows where they are natively.
     */
    std::vector<std::pair<Tag, ShadowView>> liftMounted;
    /** Views to land back in their parent, with the view to mount there; not-lifted ones are ignored. */
    std::vector<std::pair<Tag, ShadowView>> land;
    /**
     * A mounted view's parent in the native tree, before this transaction; nullopt if it isn't
     * mounted. Fabric flattens views that only lay out, so this can be an ancestor of its
     * parent in the shadow tree, and native frames are relative to it.
     */
    std::function<std::optional<Tag>(Tag)> nativeParent;
    /**
     * Views Fabric deletes in this transaction to keep drawing in the overlay, with the view as
     * it was and its frame in page coordinates; their Updates' frames are in page coordinates
     * too. They and their subtree are deleted when in `release`.
     */
    std::vector<std::pair<Tag, ShadowView>> keep;
    std::vector<Tag> release;
  };

  virtual ~MountStage() = default;
  virtual void pull(SurfaceId surfaceId, ShadowViewMutationList &mutations, Requests &requests) const = 0;
  /**
   * Where `tag` is on the page as this stage has it on screen (an animating ancestor where it is,
   * not where it's going); nullopt to leave it to the pipeline. Used to place lifted views.
   */
  virtual std::optional<Point> pageOrigin(SurfaceId /*surfaceId*/, Tag /*tag*/) const {
    return std::nullopt;
  }
};

/**
 * The renderer's mount pipeline: the only `MountingOverrideDelegate` on its surfaces, so the
 * order of what rewrites Fabric's mutations is fixed here, not by registration order
 * (docs/transitions.md, decision 22). Per transaction:
 *   1. moves across parents keep their native views (`keepMovedViews`, MountRewrites.h);
 *   2. each stage runs, in the order they were added;
 *   3. views fly in, and land from, the surface's overlay (`OverlayLifts`, MountRewrites.h).
 *
 * The overlay is the view the renderer keeps last in each root (host.ts, `surfaceOverlays`),
 * found by its `nativeID` when it's created: config that travels with the commit, not a call.
 */
class MountPipeline : public MountingOverrideDelegate {
 public:
  static constexpr const char *kOverlayNativeId = "__solidTransitionOverlay";

  struct Stats {
    solidnative::MoveStats moves;
    uint64_t lifted = 0;
  };

  bool shouldOverridePullTransaction() const override;
  std::optional<MountingTransaction> pullTransaction(
      SurfaceId surfaceId,
      MountingTransaction::Number number,
      const TransactionTelemetry &telemetry,
      ShadowViewMutationList mutations) const override;

  Stats stats() const;

  /**
   * Adds `stage`, or replaces the one added under `name` (an animator for a new runtime replaces
   * the old one's). Held weakly: a stage that's gone is skipped.
   */
  void setStage(const std::string &name, std::weak_ptr<const MountStage> stage);

  /** The pipeline, made on first use and never destroyed (surfaces hold it weakly). */
  static MountPipeline &instance();

  /**
   * Puts the pipeline on the runtime's surfaces, running and future, once per UIManagerBinding.
   * The renderer calls it before it renders anything.
   */
  static void registerWith(jsi::Runtime &rt);

 private:
  std::optional<Point> pageOrigin(SurfaceId surfaceId, Tag tag) const;

  mutable std::mutex mutex_;
  std::weak_ptr<UIManagerBinding> binding_;
  UIManager *uiManager_ = nullptr;
  std::vector<std::pair<std::string, std::weak_ptr<const MountStage>>> stages_;
  mutable std::unordered_map<SurfaceId, Tag> overlays_;
  mutable std::unordered_map<SurfaceId, solidnative::OverlayLifts<FabricMutations>> lifts_;
  /**
   * Placeholder tags. The renderer owns the surfaces' tag space: JS tags are even and surface
   * tags end in 1, so odd tags ending in 3 never collide with either.
   */
  mutable Tag nextPlaceholder_ = 1000000003;
  mutable Stats stats_;
};

} // namespace facebook::react
