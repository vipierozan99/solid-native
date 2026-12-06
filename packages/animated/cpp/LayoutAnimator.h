#pragma once

#include <folly/dynamic.h>
#include <jsi/jsi.h>
#include <react/renderer/core/EventListener.h>
#include <react/renderer/graphics/ColorComponents.h>
#include <react/renderer/animationbackend/AnimationBackend.h>
#include <MountPipeline.h>
#include <react/renderer/uimanager/UIManagerCommitHook.h>
#include <react/renderer/uimanager/UIManager.h>

#include <atomic>
#include <functional>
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
 * A stage of the renderer's mount pipeline (MountPipeline.h): it sees each transaction after the
 * reparenting rewrite, and before the overlay's. A view's config is set from JS before the commit
 * it's for (`setTransition`), kept by tag while the view's ShadowNodeFamily lives. When a
 * transaction changes a configured view's frame (an Update, or a Remove + Insert: a move,
 * within its parent or to another), the view is mounted at the frame it has on screen, and an
 * animation starts towards the new one. Each frame, the AnimationBackend's frame callback asks
 * the surfaces that animate for a mount-only pull (`ShadowTree::notifyDelegatesOfUpdates`: no
 * commit, no layout, no diff), in which this appends an Update with each view's next frame.
 * A new target while animating retargets from the frame on screen, with the velocity it has.
 *
 * Shared transitions use the same animations: JS gives a newly mounted view the rect, in page
 * coordinates, that its counterpart had (`setSharedStart`), and the view animates from
 * there.
 *
 * Reflow mode (`mode: "reflow"`) animates the size through layout instead, so the view's
 * children and siblings lay out again each frame. As a commit hook, on each React commit this
 * lays out a copy of the tree to learn the view's natural size, and pins the view's Yoga size
 * to where its animation is. Each frame commits the next size; the last commit gives the view
 * its own size back. Its origin animates like position mode.
 *
 * Overlay: a view that arrives by an Insert with somewhere to fly from (a move to another parent,
 * a shared transition) flies in the surface's overlay (a view the renderer keeps last in the
 * root), so it draws above everything and outside its ancestors' clipping. An empty placeholder
 * view takes its place in its parent, so Fabric's indices there still hold; it lands when its
 * animation ends. This asks; the pipeline lifts and lands.
 *
 * Progress: a config with a `progress` id follows that value (0 to 1, set from the UI thread's
 * graph) instead of time, for transitions a gesture drives. It ends when the value reaches 1.
 */
class LayoutAnimator : public MountStage,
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
    /** Flies in the surface's overlay when it arrives from elsewhere (see above). */
    bool overlay = true;
    /** Follows progress value `progress` (setProgress) instead of time; -1 for time. */
    int progress = -1;
    /**
     * A shared transition: both views fly in the overlay, scaled (not laid out again) to the
     * flight's rect, the counterpart fading out as this one fades in. Else the view morphs.
     */
    bool crossfade = false;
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
    /** Moves to `progress` of the way (0 to 1); done at 1. */
    void track(double progress);
  };

  void pull(SurfaceId surfaceId, ShadowViewMutationList &mutations, Requests &requests) const override;
  std::optional<Point> pageOrigin(SurfaceId surfaceId, Tag tag) const override;

  void commitHookWasRegistered(const UIManager & /*uiManager*/) noexcept override {}
  void commitHookWasUnregistered(const UIManager & /*uiManager*/) noexcept override {}
  RootShadowNode::Unshared shadowTreeWillCommit(
      const ShadowTree &shadowTree,
      const RootShadowNode::Shared &oldRootShadowNode,
      const RootShadowNode::Unshared &newRootShadowNode,
      const ShadowTreeCommitOptions &commitOptions) noexcept override;

  /** The value of progress `id` (UI thread). */
  void setProgress(int id, double value);

  /**
   * The layout transition config of `family`'s view (null: none), from JS before the commit it's
   * for. Kept while the family lives: through every clone, and when Solid inserts a node again
   * after its view was deleted (docs/transitions.md, decision 26).
   */
  void setTransition(const std::shared_ptr<const ShadowNodeFamily> &family, const folly::dynamic &config);
  /** A shared transition's start for `family`'s view: `{x, y, width, height, config}`. Taken once. */
  void setSharedStart(
      const std::shared_ptr<const ShadowNodeFamily> &family,
      const folly::dynamic &start,
      const std::shared_ptr<const ShadowNodeFamily> &source = nullptr);
  /**
   * Called with a view's tag when the shared transition it started from `setSharedStart` ends:
   * it landed, or its view was deleted. On the thread that pulls; it mustn't block.
   */
  void setOnSharedEnd(std::function<void(Tag)> callback);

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
    /** Reflow animations running now (not in `animating`: they're pinned sizes, not frames). */
    uint64_t reflowing = 0;
  };
  Stats stats() const;

  /**
   * Starts (true) or stops recording a trace of the flights, for the end-to-end tests
   * (docs/testing.md): each animation's start, every frame it steps (its rect and the props a
   * flight sets, its crossfade partner's too), and its end, with the props it lands with.
   * Stopping drops what wasn't taken. Off, recording costs a branch per step.
   */
  void setTracing(bool on);
  /** The trace recorded since the last call, oldest first: folly objects with a `type`. */
  std::vector<folly::dynamic> takeTrace();

  /** The animator of the runtime's UIManager, added to the mount pipeline on first use. */
  static std::shared_ptr<LayoutAnimator> forRuntime(jsi::Runtime &rt);
  /** The latest runtime's animator, for calls from the UI runtime; null before any. */
  static std::shared_ptr<LayoutAnimator> current();

 private:
  /**
   * What a shared flight morphs besides the frame, resolved: opacity, background color and
   * corner radii in points (top left, top right, bottom right, bottom left).
   */
  struct Visual {
    Float opacity = 1;
    std::optional<ColorComponents> color;
    Float radii[4] = {0, 0, 0, 0};
  };
  /** `view`'s Visual; nullopt if it isn't a view. */
  static std::optional<Visual> visualOf(const ShadowView &view);
  /** `view` with the props of `from` and `to` that differ, at `t` (0 to 1) of the way. */
  /** `view` with every prop a flight may set put back to its own value (or its default). */
  ShadowView settled(const ShadowView &view, const ComponentDescriptor &descriptor) const;
  ShadowView withRaw(const ShadowView &view, folly::dynamic raw, const ComponentDescriptor &descriptor) const;
  ShadowView withVisual(const ShadowView &view, const Visual &from, const Visual &to, double t, const ComponentDescriptor &descriptor) const;
  /** `view`, at its own frame, scaled to `rect`'s width and placed at its origin, at `opacity`. */
  ShadowView scaledTo(const ShadowView &view, const Rect &rect, double opacity, const ComponentDescriptor &descriptor) const;

  struct SharedStart {
    Rect rect; // page coordinates
    Config config;
    std::weak_ptr<const ShadowNodeFamily> source;
  };

  /**
   * A view's frame animation. What flies is one of: the frame alone; a morph (`morph`: props
   * from its counterpart's to its own); a crossfade (`partner`: its counterpart flies with it).
   * What drives it is its clock, a progress value (`config.progress`), or its screen's
   * transition (`kScreenProgress + screen`), which it waits for until `awaitingScreen` runs out.
   */
  struct Animation {
    SurfaceId surfaceId;
    Tag parentTag;
    ShadowView current; // what's on screen
    ShadowView final; // the latest committed view
    Config config;
    double start;
    Channel channels[5]; // x, y, width, height, and progress (0 to 1) for a morph
    /** A shared flight's props besides the frame, from its counterpart's to its own. */
    std::optional<std::pair<Visual, Visual>> morph;
    const ComponentDescriptor *descriptor = nullptr; // for `morph`'s and `crossfade`'s props
    /** Crossfading (Config::crossfade): the counterpart flying with it, fading out. */
    struct Partner {
      Tag tag;
      Tag parentTag;
      ShadowView final; // at its own frame (page coordinates when kept), to land with
      ShadowView current;
      Point toPartner; // from this view's parent's coordinates to the partner's
      bool kept = false; // deleted by Fabric: kept in the overlay until released
      const ComponentDescriptor *descriptor = nullptr;
      Float opacity = 1;
    };
    std::optional<Partner> partner;
    Float opacity = 1; // its own, which it fades in to
    /** Progress-driven: the progress update it started at (see `progressOf`). */
    uint64_t armedAt = 0;
    /**
     * Set to follow its screen's transition (`followScreen`) until the first progress event; past
     * `deadline` (ms) without one, it runs on `clock`, its own config.
     */
    struct AwaitingScreen {
      double deadline;
      Config clock;
    };
    std::optional<AwaitingScreen> awaitingScreen;
    /** The pipeline was asked to fly it in the overlay: it lands when it ends. */
    bool lifted = false;
    /** A shared flight: JS is told when it ends (`onSharedEnd_`). */
    bool shared = false;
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
    std::optional<Float> last[2]; // the last size committed
    uint64_t armedAt = 0; // as Animation's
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

  /**
   * Progress `config` follows, eased; for time-driven configs, unused. 0 until an update newer
   * than `armedAt`: the value set before an animation began belongs to the last one (a gesture
   * that ended at 1), and the reset to 0 that goes with the commit may land after it mounts.
   */
  double progressOf(const Config &config, uint64_t armedAt) const;
  /** The latest update of progress `id` (0: none yet), for `armedAt`. */
  uint64_t progressSeqOf(int id) const;
  /** Drops what's kept for views whose families are gone; amortized over calls. */
  void sweep();

  /**
   * Progress ids above this are screens' transitions: `kScreenProgress + tag` is the progress of
   * react-native-screens' screen `tag` (its `topTransitionProgress` events, read natively).
   */
  static constexpr int kScreenProgress = 1 << 30;
  /** The react-native-screens screen `tag`'s view is in, nearest first; none outside a stack. */
  std::optional<Tag> screenOf(SurfaceId surfaceId, Tag tag) const;
  /**
   * Makes `animation` follow screen `screen`'s transition instead of its clock: from the next
   * progress event, its progress is the screen's. Before `begin`.
   */
  void followScreen(Animation &animation, Tag screen, double now) const;
  /** Takes screens' progress events (`topTransitionProgress`) into `progress_`, on any thread. */
  void listenToScreens(UIManager &uiManager);
  std::shared_ptr<const EventListener> screenListener_;

  /** One `pull`: the transaction, the requests to the pipeline, and what the steps leave for later ones. */
  struct Pass {
    SurfaceId surfaceId;
    double now;
    ShadowViewMutationList &mutations;
    Requests &requests;
    /** A screen was pushed or popped: shared flights starting now follow its transition. */
    bool screenChange = false;
    /** Updates hiding counterparts Fabric deletes now that native still draws: first in the transaction. */
    ShadowViewMutationList hides;
    /** Crossfade partners kept in this transaction: no frame for them yet. */
    std::unordered_set<Tag> keptNow;
    /** The props views start a flight with, for their Create too: Android applies props there. */
    std::unordered_map<Tag, ShadowView> initial;
    /**
     * Updates for after the transaction's own (crossfade partners going back): not appended while
     * a step iterates the transaction.
     */
    ShadowViewMutationList appended;
    /** Shared flights that ended, or never started: reported last. */
    std::vector<Tag> ended;
  };
  /** Where a moved or shared view starts from, in its new parent's coordinates. */
  struct Start {
    Rect frame;
    std::optional<Config> config; // a shared transition's own
    bool across = false; // from another parent, or a shared counterpart: may fly in the overlay
    std::shared_ptr<const ShadowNodeFamily> source; // a shared counterpart
    Rect page{}; // a shared start's rect, in page coordinates
    Point parentOrigin{}; // the new parent's, on the page
  };
  /** A shared counterpart as it was before the transaction; `deleted`: it goes in this one. */
  struct Source {
    ShadowView view;
    bool deleted = false;
  };

  // The steps of `pull`, in order, with the lock held.
  /** Views created again (Solid inserted a node whose view was deleted) are in reflow mode again. */
  void rearmReflows(const ShadowViewMutationList &mutations) const;
  /** Moves and shared starts at their Insert, frame changes, deletions: rewrites the transaction. */
  void rewriteTransaction(Pass &pass) const;
  /** Shared starts for views already mounted: they fly back from where their counterpart was. */
  void startMounted(Pass &pass) const;
  /** The hides first, flights' props on their Creates, and Fabric's Updates of crossfade partners. */
  void patchTransaction(Pass &pass) const;
  /** Every animation on the surface moves on a frame; those done land and end. */
  void stepFrame(Pass &pass) const;
  /** JS hears of the shared flights that ended. */
  void reportEnds(Pass &pass) const;

  // What the steps share.
  /** The starts of this transaction's moves and shared arrivals, by tag. */
  std::unordered_map<Tag, Start> startsOf(Pass &pass) const;
  /** An Update of a view with a config: a new animation, a retarget, or following a reflow. */
  void frameChanged(Pass &pass, ShadowViewMutation &m) const;
  /** The Insert of a moved or shared view: its flight starts from `start`. */
  void arrive(Pass &pass, ShadowViewMutation &m, const Start &start) const;
  /**
   * Dresses `animation`'s first frame: as a crossfade if `crossfade` and its counterpart can fly
   * (scaled to `from`, transparent), else as a morph from the counterpart if there's one, else
   * `base` at `from`. Returns the view as it starts.
   */
  ShadowView dress(
      Pass &pass,
      Animation &animation,
      Tag tag,
      const std::shared_ptr<const ShadowNodeFamily> &source,
      bool crossfade,
      const Rect &page,
      Point parentOrigin,
      const ShadowView &base,
      const Rect &from) const;
  void setMorph(Pass &pass, Animation &animation, Tag tag, const std::shared_ptr<const ShadowNodeFamily> &source) const;
  /** Its counterpart flies with it (`page`: its rect; `parentOrigin`: this view's parent's), if it can. */
  void setCrossfade(
      Pass &pass,
      Animation &animation,
      Tag tag,
      const std::shared_ptr<const ShadowNodeFamily> &source,
      const Rect &page,
      Point parentOrigin) const;
  /** A crossfade's partner, when its flight ends early: back where it's mounted, or, if kept, gone. */
  void dropPartner(Pass &pass, Animation &animation) const;
  /** Hides `view`, which Fabric deletes now but native still draws (a popped screen's). */
  void hideDeleted(Pass &pass, const ShadowView &view, const ComponentDescriptor &descriptor) const;
  std::optional<Source> sourceView(const Pass &pass, Tag tag) const;
  /** A shared flight follows its screen's transition, if a screen was pushed or popped. */
  void withScreen(const Pass &pass, Animation &animation, Tag tag) const;
  /** Ends `it`: it lands if it was lifted (`land`), and JS hears if it was shared. */
  std::unordered_map<Tag, Animation>::iterator finish(Pass &pass, std::unordered_map<Tag, Animation>::iterator it, bool land) const;

  void begin(Animation &animation, const Rect &from, const Rect &to, double now, bool fresh) const;
  Rect frameAt(Animation &animation, double now) const;
  /**
   * `pageOrigin`, with the lock held. `onScreen`: where animating ancestors (and the view) are
   * now; else where the last commit put them.
   */
  std::optional<Point> originOf(SurfaceId surfaceId, Tag tag, bool onScreen = true) const;
  void ensureTicking() const;
  void tick();

  UIManager *uiManager_ = nullptr;
  std::weak_ptr<UIManagerAnimationBackend> backend_;

  mutable std::mutex mutex_;
  /** From `setTransition`, by tag (a family's tag never changes). */
  mutable std::unordered_map<Tag, Config> configs_;
  /** From `setSharedStart`, until the view's Insert (or the next pull, if it's mounted). */
  mutable std::unordered_map<Tag, SharedStart> sharedStarts_;
  /** The families of the views in `configs_` and `sharedStarts_`: entries go when they do. */
  std::unordered_map<Tag, std::weak_ptr<const ShadowNodeFamily>> families_;
  size_t sweepAt_ = 64;
  std::function<void(Tag)> onSharedEnd_;
  mutable std::unordered_map<Tag, Animation> animations_;
  mutable std::unordered_map<Tag, Reflow> reflows_;
  std::unordered_map<int, std::pair<double, uint64_t>> progress_; // value, update number
  uint64_t progressSeq_ = 0;
  mutable std::optional<CallbackId> callbackId_;
  mutable Stats stats_;
  bool tracing_ = false;
  mutable std::vector<folly::dynamic> trace_;
  /** Appends `event` (with `time` set to `now`) while tracing, up to a cap. */
  void trace(double now, folly::dynamic event) const;
  /** A view as the trace shows it: its frame, and the props a flight sets (typed and raw). */
  static folly::dynamic traceView(const ShadowView &view);
  void traceStart(const Pass &pass, Tag tag, const Animation &anim, bool retarget, const Rect &from) const;
};

} // namespace facebook::react
