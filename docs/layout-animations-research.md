# Layout, entering/exiting and shared-element transitions: research

**What shipped, and the decisions taken, are in docs/transitions.md.**

Research for option "2b" in the animation discussion: per-view layout transitions done in C++,
on top of `@solid-native/animated` (docs/animated.md). It covers how Reanimated 4.5.1, React
Native 0.88, the web (Solid, Motion, View Transitions, Svelte, Vue) and native toolkits
(SwiftUI, UIKit, Compose, Android Views, Flutter) do it. It ends with a proposed design. Nothing
here is built yet.

## 1. The patterns everyone uses

1. **Lay out once at the target, then interpolate frames** (Core Animation, SwiftUI, Android
   `ChangeBounds`, Reanimated, RN's `LayoutAnimation`). Layout runs once, in the new state. A
   presentation layer moves each animated view's frame from its old geometry to its new one, with
   no layout pass per frame. It's cheap and retargets naturally: a new commit gives a new target,
   and the animation keeps its current value and velocity. The cost: descendants jump straight to
   their final position inside the moving view, and content snaps to its final size.
2. **Lookahead plus approach: real layout every frame** (Compose `LookaheadScope` /
   `animateBounds`, MotionLayout, Flutter `AnimatedContainer`, the RN ViewTransition RFC's
   "Option 1"). Each frame re-measures the animating node, so siblings and text reflow around a
   growing box. It's correct, but it costs a layout pass per frame. Compose only runs the
   approach pass for nodes still in progress.
3. **Clip or scale rather than reflow** (`animateContentSize`, Flutter `AnimatedSize`,
   `skipToLookaheadSize`, `scaleToBounds`). Lay out the content at its final size once, then
   animate the container's clip or scale. Scaling distorts borders, radii and text unless
   children are counter-scaled (Motion's projection tree does this). That's why transform-only
   FLIP works well for moves and badly as the default for size changes.
4. **An overlay layer for exiting and shared elements** (Android `ViewOverlay`/`GhostView`,
   Flutter's Navigator overlay, Compose's `SharedTransitionLayout` overlay, Reanimated's
   "carrier", the web's `::view-transition` top layer). Drawing above everything escapes parent
   clipping and z-order, which is SwiftUI `matchedGeometryEffect`'s weak spot. It needs a way to
   clip again (Compose `OverlayClip`) and a way to lift other UI such as a FAB above it.
5. **The framework owns removal deferral**: SwiftUI, Compose `AnimatedVisibility`, Android
   `LayoutTransition`, Flutter `AnimatedSwitcher`, Motion `AnimatePresence`, Svelte, Vue,
   Reanimated. Flutter's `AnimatedList.removeItem(builder)`, where the user rebuilds the dead
   item, is the clumsy counter-example. Re-inserting a view while it exits should revive it:
   SwiftUI and Svelte reverse from the current progress.
6. **Retarget, don't restart.** Core Animation and SwiftUI timing curves are additive. SwiftUI
   springs merge (`shouldMerge`) and keep their velocity. Compose's `DeferredTargetAnimation`
   takes a new target every pass. UIKit retargets interactive springs and carries their velocity
   into the release.
7. **Navigation is a seekable transition.** Shared elements hang off one progress value: Compose
   `SeekableTransitionState` with predictive back, the route animation for Flutter Hero, Android
   `TransitionSeekController`, react-native-screens' `onTransitionProgress` in Reanimated. UIKit's
   rule is a good invariant: "the system never cancels an interrupted push; it's converted into a
   pop."

## 2. Reanimated 4.5.1 (source read: `Common/cpp/reanimated/LayoutAnimations`)

**Where it hooks in.** It's a `MountingOverrideDelegate` on each surface's
`MountingCoordinator`, registered lazily from its commit hook on the first commit. It never
touches the shadow tree, and the C++ side doesn't depend on React (no Fiber, no keys). It needs
only tags, `ShadowView`s and component-name strings.

**Frames.** A worklet on the UI runtime (`withStyleAnimation`) reports each tick's style through
`_notifyAboutProgress(tag, style)`. C++ stores `{newProps, Frame}` in a per-surface update map.
Once per frame, `shadowTree.notifyDelegatesOfUpdates()` triggers a mount-only pull: no commit, no
layout, no diff. `MountingCoordinator::pullTransaction` hands the delegate an empty mutation list,
and the delegate appends `Update(currentView, finalView with patched layoutMetrics.frame)` for
each animating tag. RN's own `LayoutAnimation` uses the same "empty pull" trick, driven from the
platform's `animationTick`.

**Detection** (Legacy proxy `pullTransaction`):
- Entering: an `Insert` whose tag has an ENTERING config. It emits an extra `Update` that sets
  opacity to 0, so nothing flashes before the UI-thread start runs.
- Layout: an `Update` whose frame changed on a tag with a LAYOUT config. The `Update` is
  swallowed and animated instead. If an animation is already running, only its target is
  swapped.
- Exit vs move: a `Remove` with a `Delete` is an exit; a `Remove` without one is a move.

**Exiting views.** The proxy holds back `Remove`/`Delete` for exiting subtrees: a `MutationNode`
forest, `startAnimationsRecursively` and `maybeDropAncestors`. Because the ghosts stay in the host
tree, **every later `Insert`/`Remove` index from the diff has to be shifted**
(`updateIndexForMutation`). RN's `LayoutAnimationKeyFrameManager` has several hundred lines of the
same fix-ups. Reanimated's "Experimental" proxy gave up on that: it re-inserts exiting views at the
end of their parent, which changes their z-order, and keeps a full mirror of the host tree with
asserts. Exits under an `RNSScreen` being popped are skipped.

**Pitfalls they hit:**
- On Android, `pullTransaction` runs on the commit thread (the JS thread), so starts are posted
  to the UI thread. A cancel can arrive before its start (issue #7493); they fixed it with
  generation handles (`pendingStarts_`).
- One `recursive_mutex` guards the whole proxy.
- If an entering animation finishes before its view is mounted, opacity has to be restored with
  a real commit.
- While an animation runs, the host tree differs from the shadow tree. `measure` returns the
  final layout.
- Taking `UIManager::setAnimationDelegate` (one slot) disables RN's `LayoutAnimation`.
- Entering configs are keyed by `nativeID` only because React has no tag before the commit.

**Shared elements.** Only with the compile-time flag `ENABLE_SHARED_ELEMENT_TRANSITIONS` (off by
default), which swaps in the Experimental proxy. It hides both ends and clones the source
`ShadowView` under a made-up tag (`10000002`) as the root's last child. That copies **one view,
not its subtree**: fine for an Image, not for a card. Absolute positions are computed by walking
up the tree, correcting for scroll offsets, the RNSScreen header and parent transforms. Progress
sync with the native stack (`onTransitionProgress`, `onGestureCancel`) is **iOS only**; Android is
skipped.

**Coexistence.** `mountingOverrideDelegates_` is a vector. Each delegate whose
`shouldOverridePullTransaction()` returns true gets the previous delegate's output, in
registration order: RN's `LayoutAnimation` driver (Android flag `enableLayoutAnimationsOnAndroid`,
off by default), NativeAnimated, `ViewTransitionModule`, then ours. Commits from the
AnimationBackend reach the delegates as ordinary mutations. Its direct non-layout writes bypass
mounting.

## 3. React Native 0.88: ViewTransition

`ReactCommon/react/renderer/viewtransition/ViewTransitionModule` is the C++ side of React's
`<ViewTransition>`. It sits behind the `viewTransitionEnabled` flag, off by default, and is wired
by react PR #35764. Under RN RFC #1011 (still open, Android prototype) it is reached through
`nativeFabricUIManager`: `startViewTransition(cb)`, `applyViewTransitionName(node, name, class)`,
`createViewTransitionInstance`.

What it does:
- Captures old and new layout per name.
- Takes Android-only bitmap snapshots of the old views.
- Adds "pseudo-element" shadow nodes under the root through a commit hook.
- Queues overlapping transitions.

It **drives no animation**: JS animates with Animated, on `ready`. The RFC is useful reading:
- It rejects the Reanimated clone approach (two host views, only the container animates).
- For updates and shared elements in the short term, it wants to tween real layout props so
  Yoga reflows (pattern 2).
- In the long term it wants to reparent the ShadowNode into a root overlay. Fabric can't do that
  today.
- Its open questions are live vs snapshot old views (video, swipe-back reversal) and transitions
  across roots (native-stack screens).

Worth watching, not building on yet.

## 4. The web

**Solid.**
- Solid 2.0.4 has no animation or view-transition primitive in core. A `<ViewTransition>`
  boundary is a proposal only (solidjs/solid `documentation/proposals/view-transitions.md`, Sept
  2026). Its useful ideas:
  - "A view transition is a transition whose completion is animated."
  - Enter, exit or update is decided by whether a named node is connected across a commit, not by
    which control-flow component caused it.
  - Synchronous writes that never pend (typing) never animate.
  - The whole commit runs inside the transition callback. They rejected splitting it into "state
    applied, DOM held", because reads and the DOM would disagree.
- `@solid-primitives/transition-group` (`createSwitchTransition`, `createListTransition`) defers
  removal **below the owner tree**:
  - Solid disposes the branch as usual: effects stop, cleanups run.
  - The resolved DOM node survives in a closure array until `done()` or `finishRemoved()`.
  - So the exiting subtree is frozen and no longer reactive.
- `solid-transition-group` does hand-rolled FLIP for list moves.
- Nobody has ported Motion's layout projection to Solid.
- Solid makes this easier than React: there are real nodes you can hold onto after disposal, a
  stable identity per `<For>` row, and `flush()` as a synchronous commit point. It also makes it
  harder: disposal is eager, so reversing an exit recreates the content rather than resuming it.

**Motion (Framer Motion) `layout` / `layoutId`.**
- A projection tree. It measures before the commit (`willUpdate`) and after it, in batched
  read/write phases, then animates a *target box* with transforms.
- Targets are parent-relative, so nested layout animations compose. That was learned from
  over-projection bugs.
- Child distortion is undone with an accumulated `treeScale` counter-scale.
- `borderRadius` becomes percentages and `boxShadow` is divided by the scale. Border width can't
  be corrected.
- `layoutId` keeps a stack per id (`lead`, `prevLead`) that survives an unmount and remount within
  one commit. It crossfades if both ends are alive.
- `AnimatePresence` keeps removed children mounted (live, `inert`) until their exits report done.
- `mode="popLayout"` pins the exiting element `position: absolute` at its old offset, so
  siblings reflow and animate at once.

**View Transitions API.**
- Snapshots old named elements as images, renders the new state live, and animates a
  pseudo-element tree in the top layer.
- No scale-correction problem and no measuring code.
- But the old state is a raster, aspect changes stretch, nothing is interactive during the
  transition, and transitions are global and can't be interrupted.
- Element-scoped `Element.startViewTransition` (Chrome 147) and nested groups (Chrome 140) fix
  the clipping and z-order problems.

**Svelte 5** keeps exiting nodes *inside* the reactive tree: `pause_effect` marks the branch
`INERT`, runs `transition.out`, then destroys it. `resume_effect` reverses from the current
progress. **Vue** works like the Solid primitives: the component unmounts and the element lingers
until `leave(el, done)`. Both FLIP list moves.

## 5. What this means for Solid Native

Our situation differs from everyone above in two ways:
- **We own the tree.** The renderer's JS mirror decides what `completeRoot` contains, and Solid
  tells it exactly which nodes are inserted and removed. Reanimated and RN infer intent from the
  mutation stream because React owns the tree. That's where most of their complexity and bugs
  come from: index fix-ups for ghosts, the `nativeID` bridge, the "move or exit" heuristics.
- **We already have a UI-thread graph** with springs that keep velocity, decay and composition,
  plus a commit path for layout props.

### Proposed design

**A. Exits in the renderer, not the mount layer.**
- When Solid removes a node that has an `exiting` config (or has one in its subtree), the
  renderer keeps it in the mirror as a ghost: owner disposed, subtree frozen, not interactive.
  This is the Solid-primitives and Vue model.
- The ghost is pinned `position: absolute` at its last frame (Motion's `popLayout`), so siblings
  reflow straight away. The frame comes from the shadow node's layout metrics, which Yoga gives
  before transforms.
- The exit runs as ordinary UI values (opacity, transform), and its callback removes the ghost.
- The shadow tree and host tree never disagree, so **none of the index-shifting code is needed**.
- Re-inserting a ghosted node cancels its exit. Solid recreates content anyway, so "revive" means
  "cancel the old ghost, the new node enters".
- A dev overlay or the Elements tab marks ghosts.
- Cost: ghosts take part in Yoga layout (absolute, so siblings are unaffected) until they finish.

**B. Entering in the renderer too.** The renderer knows a node's tag at creation. Its config and
start values go out as UI values in the same commit, using the existing same-frame delivery, so
Reanimated's opacity-0 and "restore opacity if it finished early" hacks aren't needed.

**C. Layout transitions in C++: the only part that needs the mount override.**
- One `MountingOverrideDelegate` per surface in `SolidUIModule`, registered through
  `addOnSurfaceStartCallback` and registered last. Its `shouldOverridePullTransaction()` returns
  true only while something animates or a tag is configured.
- The renderer registers `layout` configs by tag before `completeRoot`.
- In `pullTransaction`, an `Update` on a configured tag whose `layoutMetrics.frame` changed becomes
  an animation from the *currently presented* frame to the new one (pattern 1). If one is already
  running, retarget it and keep the velocity (pattern 6).
- Frames are stepped by the existing graph, from the AnimationBackend frame callback. Each frame
  calls `notifyDelegatesOfUpdates()` on dirty surfaces and emits patched `Update`s. This is
  Reanimated's `addOngoingAnimations`, without its JS contract.
- Moves: a `Remove`+`Insert` of the same tag inside one transaction (keyed `<For>` reorders) are
  layout changes, animated in parent-relative coordinates so nested layout animations compose.
- Children keep their final relative layout. The opt-in size modes below cover the cases where
  that looks wrong.
- Threading: one lock, and generation handles on any start posted to the UI thread (Android pulls
  on the JS thread).

**D. Opt-in modes for size changes.**
- `layout="position"`: animate the origin only, snap the size.
- default: animate the frame. Children snap.
- `layout="reflow"` (accordions, text that should rewrap): animate real `width`/`height` through
  the existing UI-value commit path, so Yoga re-lays out each frame (pattern 2). This mostly
  exists already: a UI value on `height` is a layout prop. What's missing is the target size,
  which the C++ diff can supply. It's the expensive mode, so it's opt-in.

**E. Shared elements: last, and in two steps.**
- Registry `Map<tag name, {lead, prevLead}>` that survives an unmount and remount in one commit
  (Motion).
- A carrier in a root overlay the renderer owns (pattern 4). Unlike Reanimated, we can *move the
  live subtree* into it: Fabric sees a same-tag move. Or Solid can render a live copy in a portal.
  Either way images stay loaded and the whole subtree comes along, not one `ShadowView`.
- Frames come from the committed shadow tree: the source on the screen below, which stays
  mounted, and the target after its first layout.
- First step: driven by a spring, not interactive, with the native push animation set to `fade`.
- Second step: driven by one progress value, react-native-screens' `onTransitionProgress` through
  `onTransitionProgressUI`. Adopt UIKit's "an interrupted push becomes a pop". Open question:
  Reanimated only does this on iOS, so it's unknown whether react-native-screens reports
  per-frame progress for the Android native stack, especially predictive back. Check this before
  committing to step two.

**F. API shape.**
- Per-view props `entering`, `exiting`, `layout`, with Reanimated-style builders (`FadeIn`,
  `SlideInLeft.springify()`, `LinearTransition`) on our `withTiming`/`withSpring`.
- A `sharedTag` prop.
- Optionally a `<Presence mode="sync|wait|popLayout">` for switches. Following Solid's proposal,
  keep names and kinds (enter, exit, update, share) compatible with React's `<ViewTransition>`
  where it costs nothing.

### Solid's `<ViewTransition>` proposal: don't wait for it

The proposal (solidjs/solid `documentation/proposals/view-transitions.md`, read Dec 2026) is
"PROPOSAL ONLY. Nothing in this document is implemented". It's planned as a 2.x minor, with no
date, after a design decision, a performance spike and release bandwidth. It doesn't cover what's
proposed above:

- **It's for the browser.** It's built on `document.startViewTransition` snapshots. The
  component, coordinator and naming live in `@solidjs/web`. Core gets one slot, filled when the
  module is imported, that intercepts transition completion; there "the scheduler issues the
  platform call itself". It never mentions custom renderers, and it has no renderer adapter.
- **Snapshots only.** No per-view layout animation, and exiting elements are images, not live
  nodes.

So the `layout`, `entering` and `exiting` props (A to D) don't depend on it. What overlaps is a
boundary that says which commits are animated, plus shared elements by name. Its activation rule
lives in Solid's scheduler: a transaction settling, or a `Loading` boundary changing readiness,
animates; synchronous writes like typing don't. For that part:

- Keep names and kinds compatible: `name`, `enter`, `exit`, `update` and `share`, and transition
  types on `action(..., { types })`.
- Build the boundary itself (and E) after the proposal settles. If core's slot ships, implement
  it natively: the renderer owns `flush` and `completeRoot`, so it can run the whole commit inside
  a native transition, as the proposal does with the browser's.
- Ask upstream for a renderer-provided adapter in place of the hard-coded browser call before it
  ships.

### What not to do
- Don't take `UIManager::setAnimationDelegate`, and don't use `configureNextLayoutAnimation` at
  the same time as C. Its Android flag is off by default anyway.
- Don't use bitmap snapshots for same-screen work. They lose live content, and in 0.88 they're
  Android only.
- Don't re-append ghosts at the end of their parent (Reanimated Experimental): it changes their
  z-order.

### Open questions to spike
1. Does a `MountingOverrideDelegate` registered after NativeAnimated's see a clean mutation
   stream, with the AnimationBackend flags we already set? Is `notifyDelegatesOfUpdates` per frame
   cheap enough with 800 animated views (the benchmark scene)? **Answered: yes and yes**
   (docs/layout-spike.md). Watched views also need `collapsable: false`, and transitions
   should be stepped in C++, not per view in worklets.
2. Does pinning a ghost `position: absolute` from Yoga's frame hold up under transformed and
   scrolling parents?
3. react-native-screens on Android: is there per-frame transition progress (and predictive back)?
4. Shared elements: does moving a live subtree into a root overlay, as a same-tag move, keep image
   and video state across the move?

## Sources

Code read: Reanimated 4.5.1 `Common/cpp/reanimated/LayoutAnimations/*`,
`NativeModules/ReanimatedModuleProxy.cpp`, `Fabric/ReanimatedCommitHook.cpp`,
`src/createAnimatedComponent/AnimatedComponent.tsx`; RN 0.88
`ReactCommon/react/renderer/{animations,viewtransition,mounting/MountingCoordinator.cpp,animationbackend}`.

- Solid: [view-transitions proposal](https://github.com/solidjs/solid/blob/main/documentation/proposals/view-transitions.md),
  [@solid-primitives/transition-group](https://github.com/solidjs-community/solid-primitives/blob/main/packages/transition-group/src/index.ts),
  [solid-transition-group](https://github.com/solidjs-community/solid-transition-group),
  [Road to 2.0](https://github.com/solidjs/solid/discussions/2425)
- Motion: [projection source](https://github.com/motiondivision/motion/tree/main/packages/motion-dom/src/projection),
  [layout docs](https://motion.dev/docs/react-layout-animations),
  [AnimatePresence](https://motion.dev/docs/react-animate-presence)
- View Transitions: [Chrome 2025](https://developer.chrome.com/blog/view-transitions-in-2025),
  [element-scoped](https://developer.chrome.com/blog/element-scoped-view-transitions),
  [React `<ViewTransition>`](https://react.dev/reference/react/ViewTransition),
  [react #35764](https://github.com/facebook/react/pull/35764),
  [RN RFC #1011](https://github.com/react-native-community/discussions-and-proposals/pull/1011)
- Svelte [effects.js](https://github.com/sveltejs/svelte/blob/main/packages/svelte/src/internal/client/reactivity/effects.js)
- Reanimated [shared element transitions](https://docs.swmansion.com/react-native-reanimated/docs/shared-element-transitions/overview)
- Apple: [WWDC23 10156](https://developer.apple.com/videos/play/wwdc2023/10156/),
  [WWDC24 10145](https://developer.apple.com/videos/play/wwdc2024/10145/),
  [TransitionPhase](https://developer.apple.com/documentation/swiftui/transitionphase)
- Compose: [shared elements](https://developer.android.com/develop/ui/compose/animation/shared-elements),
  [with Navigation](https://developer.android.com/develop/ui/compose/animation/shared-elements/navigation),
  [ApproachLayoutModifierNode](https://developer.android.com/reference/kotlin/androidx/compose/ui/layout/ApproachLayoutModifierNode),
  [animateBounds](https://developer.android.com/reference/kotlin/androidx/compose/animation/animateBounds.modifier)
- Flutter [Hero](https://api.flutter.dev/flutter/widgets/Hero-class.html)
