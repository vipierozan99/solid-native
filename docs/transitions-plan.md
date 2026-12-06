# Plan: shared transitions across navigation

Goal: a view with a `sharedTransitionTag` in two screens of a native stack flies between them
on push and pop, as one motion with the screen's transition. Where this file and
docs/transitions.md disagree, this file is the plan and transitions.md is what's built.

State on 2026-12-06: a push flies (the source is hidden until it lands). A pop lands about one
header height too high, then jumps into place. Only the frame animates. The flight keeps its own
timing. Matching is by tag across the whole app.

## Steps

1. **Pop landing.** A flying view's offset in the overlay is computed once, when it's lifted
   (`MountPipeline.cpp`, `pageOrigin`). Likely cause, to confirm: on Android
   react-native-screens shifts a screen by its header height in the shadow tree, from state the
   native side sends back; the inbox's state is stale when it comes back, and its correction
   moves only an ancestor, which the flight doesn't follow. Fix: recompute each lifted view's
   offset in every transaction, and retarget the flight smoothly when its target's page position
   changes, not only its own frame. This also covers any ancestor moving during a flight.
2. **Flights follow the screen's transition.** react-native-screens reports the transition's
   progress (Android: every animation frame, `ScreensAnimation.kt`; `onTransitionProgress`).
   React Native lets C++ listen to events natively (`EventDispatcher::addListener`), on the
   thread that dispatches them. A flight started in the commit that pushes or pops a screen is
   driven by that screen's progress, not its own clock. `sharedTransitionStyle` stays for
   flights within a screen.
3. **More than the frame.**
   - Interpolate visual props during the flight: border radius, background color, opacity,
     borders. The animator sends an Update per frame already; it can carry cloned props.
   - Crossfade, as the web does: lift both views into the overlay, fly them along the same path,
     scale their content rather than relaying it out, and crossfade. Live views, not snapshots.
     Default for flights between screens.
4. **Scoped matching.** The navigation package limits matching to the two screens in the
   transition, like Reanimated 4.5's `SharedTransitionBoundary`; an explicit boundary component
   for other cases.
5. **Modals (Android).** A modal in the stack is a fragment in the same hierarchy, so the
   overlay should already draw above it: check.

## Progress

Notes for docs/transitions.md once the plan is done.

- **Step 1, done.** The cause wasn't the header height. Fabric flattens views that only lay out
  (the inbox row, a `View` with no background), so a view's native parent can be an ancestor of
  its shadow parent, and native frames are relative to it. Arrivals use the frames in Fabric's
  mutations, which account for that; a mounted view flying back took its parent and frame from
  the shadow tree, so it flew to its offset in the row, placed in the screen's content: 75 dp
  too high. The pipeline now gives stages each view's native parent (`Requests::nativeParent`,
  from its copy of the native tree), and the animator places a mounted view by its page origin
  less that parent's. The overlay offset was already recomputed on every Update.
- Found with step 1: on a pop, the departing view stays visible while the screen slides out.
  JS hides it (opacity 0) in the commit that removes the screen, so the change never reaches
  native, and react-native-screens keeps the screen's views for the exit. Needs native props:
  step 3.
- **Step 3, morph: done.** JS passes the counterpart's shadow node with each shared start
  (`setSharedStart(node, start, source)`). The animator resolves both views' opacity,
  background color and corner radii (`resolveBorderMetrics`), and a fifth channel (progress 0
  to 1) interpolates the ones that differ; each frame's Update carries props cloned through the
  component's `cloneProps` with `RawProps`, which reach Android through both its props paths.
  The counterpart's props are read from its Update's or Delete's old view in the transaction
  (JS may hide it in the same commit), else from the tree. A counterpart deleted in the
  transaction (the popped screen's) gets an Update to opacity 0 before its Delete: native keeps
  drawing it while the screen slides out. Checked on the emulator (stack scenario): the avatar
  stays round, and only one shows on pop.
- **Step 3, crossfade: done, opt-in** (`LinearTransition.crossfade()`; the default waits for
  step 4). Both views fly in the overlay along the same path: each keeps its own layout and is
  scaled to the flight's rect by a transform (uniform, by width, about its center), the
  arriving one fading in, its counterpart fading out. A mounted counterpart is lifted and lands
  back with its props as on the tree. One that Fabric deletes in the transaction (a popped
  screen's) is kept as copies: new tags, Created from its subtree's views and Inserted into the
  overlay; its own views stay where they are, hidden, and go with the screen. Alternative: move
  the view itself into the overlay. It can't be on Android: react-native-screens' removal
  transition (`startViewTransition`) keeps a popped screen's views attached to their parent, so
  inserting one elsewhere throws ("already has a parent"). A custom overlay view calling
  `endViewTransition` could take it, at the cost of reaching into react-native-screens' views.
  A flight replaced or deleted early puts its counterpart back (or releases the copies).
- Found with the crossfade: props cloned with `RawProps` have only the given raw props unless
  React Native accumulates them (`enableAccumulatedUpdatesInRawPropsAndroid`, off here), and
  Android creates a view from its raw props. A view created by a flight had no background. The
  animator now clones over the view's own raw props.
- **Step 2, done.** The animator listens to events natively (`UIManager::addEventListener`;
  it returns false, so JS still gets them) and takes each screen's `topTransitionProgress` as
  progress `kScreenProgress + screen tag`. A shared flight that starts in a transaction that
  creates or deletes an `RNSScreen` follows the progress of the screen its view is in, through
  the progress-driven path layout transitions already had, without its own easing (the
  screen's progress is eased already). That screen is the one coming in, on push and on pop.
  It holds at its start until the first event (about 45 ms after the commit on the emulator)
  and runs on its own clock if none comes within 300 ms. Its config's duration and easing then
  only apply to flights within a screen. Checked on the emulator: the avatar lands as the
  screen's slide ends.
- **Step 4, done.** `@solid-native/core` has `SharedTransitionScopeContext`: a group, and a
  key within it. Two views match only in the same group, and there only if the group pairs
  their keys; views outside any scope match as before, across the app. The navigation stack
  gives each screen its key in one group per stack. The group pairs a screen with itself, and
  the two screens of the latest push or pop (from the top key before and after each change of
  the entries). So pushing a third screen flies from the second, not the first, and popping to
  the top flies back to the first. `SharedTransitionBoundary` (core, re-exported by animated)
  is a group where everything below matches. Between two screens, a flight crossfades unless
  its style sets `crossfade` either way. The context lives in core because navigation doesn't
  depend on animated.
- **Step 5, checked: nothing to do on Android.** A modal in the stack (`presentation: "modal"`)
  is a fragment in the same hierarchy, under the surface's root, so the overlay draws above
  it. The stack demo's `modal` scenario flies the avatar into the compose modal and back, over
  the sliding sheet both ways, following its transition (step 2).
- Known: halfway through, two identical views at half opacity each show through (about 75%
  coverage). The web blends with `plus-lighter` to avoid it; Android Views have no such blend
  mode across siblings. Acceptable for now.

## Not possible for now

- Android has no in-app predictive back in react-native-screens 4.31's stack, so a back
  gesture can't scrub the flight: Back is an animated pop (step 2 covers it). It would need
  react-native-screens to support it, or our own stack animation.

## iOS (not built or tested: no hardware)

Flagged so the design doesn't rule iOS out:
- Swipe-back: UIKit calls `viewWillDisappear` when the swipe begins (`onWillDisappear`), and
  react-native-screens sends `onGestureCancel` and `onTransitionProgress`. JS can lift the views
  at the start, native scrubs by progress, and a cancel lands them back. Fits step 2.
- Modals are presented above the root view, so the surface's overlay draws under them: one
  overlay per presentation, which the lift already takes as a parameter.
- Progress events on iOS are dispatched from the main thread too; step 2's native listener works
  the same way.
