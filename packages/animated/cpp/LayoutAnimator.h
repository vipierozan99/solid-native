#pragma once

#include <folly/dynamic.h>
#include <jsi/jsi.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <react/renderer/mounting/MountingOverrideDelegate.h>
#include <react/renderer/uimanager/UIManagerCommitHook.h>
#include <react/renderer/uimanager/UIManager.h>

#include <atomic>
#include <memory>
#include <mutex>
#include <optional>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace facebook::react {

/**
 * Layout transitions (docs/transitions.md): animates the frames of views that have a `layout`
 * config, from where they are on screen to where the latest commit put them.
 *
 * A `MountingOverrideDelegate` on every surface, after the renderer's reparenting pass. When a
 * transaction changes a configured view's frame (an Update, or a Remove + Insert: a move,
 * within its parent or to another), the view is mounted at the frame it has on screen, and an
 * animation starts towards the new one. Each frame, the AnimationBackend's frame callback asks
 * the surfaces that animate for a mount-only pull (`ShadowTree::notifyDelegatesOfUpdates`: no
 * commit, no layout, no diff), in which this appends an Update with each view's next frame.
 * A new target while animating retargets from the frame on screen, with the velocity it has.
 *
 * Shared transitions use the same animations: JS gives a newly mounted view the rect, in page
 * coordinates, that its counterpart had (`setSharedStart`), and the view animates from there.
 *
 * Reflow mode (`mode: "reflow"`) animates the size through layout instead, so the view's
 * children and siblings lay out again each frame. As a commit hook, on each React commit this
 * lays out a copy of the tree to learn the view's natural size, and pins the view's Yoga size
 * to where its animation is. Each frame commits the next size; the last commit gives the view
 * its own size back. Its origin animates like position mode.
 */
class LayoutAnimator : public MountingOverrideDelegate,
                       public UIManagerCommitHook,
                       public std::enable_shared_from_this<LayoutAnimator> {
 public:
  struct Easing {
    enum class Kind { Linear, Quad, Cubic, Sin, Circle, Exp, Ease, Bezier, In, Out, InOut };
    Kind kind = Kind::Linear;
    double p[4] = {0, 0, 0, 0};
    std::shared_ptr<const Easing> inner;
    double operator()(double t) const;
    /** From `["bezier", x1, y1, x2, y2]`, `["out", ["quad"]]`, ...; null for the default. */
    static std::shared_ptr<const Easing> parse(const folly::dynamic &descriptor);
  };

  struct Config {
    enum class Kind { Timing, Spring };
    Kind kind = Kind::Timing;
    double duration = 300;
    double delay = 0;
    std::shared_ptr<const Easing> easing; // null: ease in-out quad, like withTiming
    double mass = 1;
    double stiffness = 100;
    double damping = 10;
    bool overshootClamping = false;
    double restDisplacementThreshold = 0.01;
    double restSpeedThreshold = 2;
    /** Animates the origin only; the size changes at once. */
    bool positionOnly = false;
    /** Animates the size through layout (pinned each frame), and the origin as `positionOnly`. */
    bool reflow = false;
    static Config parse(const folly::dynamic &config);
  };

  /** One coordinate of a frame, going from `from` to `to`, with `v0` units/s at its start. */
  struct Channel {
    double from = 0;
    double to = 0;
    double v0 = 0;
    double value = 0;
    double velocity = 0;
    bool done = true;
    void start(double fromValue, double toValue, double velocityNow);
    /** Moves to `elapsed` ms after its start. */
    void step(const Config &config, double elapsed);
  };

  bool shouldOverridePullTransaction() const override;
  std::optional<MountingTransaction> pullTransaction(
      SurfaceId surfaceId,
      MountingTransaction::Number number,
      const TransactionTelemetry &telemetry,
      ShadowViewMutationList mutations) const override;

  void commitHookWasRegistered(const UIManager & /*uiManager*/) noexcept override {}
  void commitHookWasUnregistered(const UIManager & /*uiManager*/) noexcept override {}
  RootShadowNode::Unshared shadowTreeWillCommit(
      const ShadowTree &shadowTree,
      const RootShadowNode::Shared &oldRootShadowNode,
      const RootShadowNode::Unshared &newRootShadowNode,
      const ShadowTreeCommitOptions &commitOptions) noexcept override;

  void configure(Tag tag, std::optional<Config> config);
  /** The rect `tag`'s counterpart had, in page coordinates: its next Insert animates from it. */
  void setSharedStart(Tag tag, Rect pageRect, Config config);

  struct Stats {
    uint64_t started = 0;
    uint64_t retargeted = 0;
    uint64_t moves = 0;
    uint64_t shared = 0;
    uint64_t finished = 0;
    uint64_t frames = 0;
    uint64_t animating = 0;
    uint64_t reflows = 0;
    uint64_t reflowFrames = 0;
  };
  Stats stats() const;

  /** The animator of the runtime's UIManager, registered on its surfaces on first use. */
  static std::shared_ptr<LayoutAnimator> forRuntime(jsi::Runtime &rt);

 private:
  struct Animation {
    SurfaceId surfaceId;
    Tag parentTag;
    ShadowView current; // what's on screen
    ShadowView final; // the latest committed view
    Config config;
    double start;
    Channel channels[4]; // x, y, width, height
  };

  /** A view in reflow mode, and its size animation while it has one. */
  struct Reflow {
    Config config;
    std::shared_ptr<const ShadowNodeFamily> family;
    /** The view's props in the last React commit: its own size, put back when the animation ends. */
    Props::Shared base;
    bool animating = false;
    double start = 0;
    Channel size[2]; // width, height
  };
  /** A size to commit for a reflow view: points per axis, or its own (from `base`) where empty. */
  struct Pin {
    std::optional<Float> size[2];
    Props::Shared base;
  };
  using Pins = std::unordered_map<Tag, Pin>;
  static RootShadowNode::Unshared applyPins(const RootShadowNode &root, const std::unordered_set<std::shared_ptr<const ShadowNodeFamily>> &families, const Pins &pins);
  /** The pin for `reflow`'s current size; false once its animation is over. */
  static bool pinFor(Reflow &reflow, Pin &pin);

  void begin(Animation &animation, const Rect &from, const Rect &to, double now, bool fresh) const;
  Rect frameAt(Animation &animation, double now) const;
  /** A node's origin on the page (as `measure` gives it), with animating ancestors where they are on screen. */
  std::optional<Point> pageOrigin(SurfaceId surfaceId, Tag tag) const;
  void ensureTicking() const;
  void tick();
  void updateActive() const;

  UIManager *uiManager_ = nullptr;
  std::weak_ptr<UIManagerAnimationBackend> backend_;

  mutable std::mutex mutex_;
  std::unordered_map<Tag, Config> configs_;
  mutable std::unordered_map<Tag, std::pair<Rect, Config>> sharedStarts_;
  mutable std::unordered_map<Tag, Animation> animations_;
  mutable std::unordered_map<Tag, Reflow> reflows_;
  mutable std::optional<CallbackId> callbackId_;
  mutable Stats stats_;
  mutable std::atomic<bool> active_{false};
};

} // namespace facebook::react
