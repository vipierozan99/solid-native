# Transitions: architecture review

A review of the transitions work (docs/transitions.md) after the overlay, progress and presence
features landed (1bdf5fd). It asks which parts are hacky, which complexity is essential, which is
inherited from React Native and which is our own, whether we work at the right level, and
whether patching Fabric would help. The last section is the plan that came out of it, and what
changed in it once the code was read closely.

## Essential complexity

These are hard in every animation framework (Framer Motion, Reanimated, SwiftUI):
- retargeting an animation that is already running, and cancelling one;
- exits, which keep a removed view alive after the framework has let go of it;
- presence ordering (`sync`, `wait`, `popLayout`);
- matching shared elements;
- gesture progress versus clock time.

`startExit`, the presence modes and the progress maths are about the size this needs. They aren't
the problem.

## Inherited from React Native

**Fabric assumes it alone owns the native view tree, and we no longer let it.**
- `Reparenting.cpp` and `LayoutAnimator::liftPass` both rewrite the mutation list Fabric makes
  after its diff.
- The overlay makes this worse. Fabric thinks a flying view is in its new parent, while native
  has it in the overlay. Every later Insert, Remove, Update and Delete then has to be
  translated, which is what the tracked placeholder indices do.
- That is a second, informal model of where native views are, spread over `lifted_`,
  `overlayChildren_` and the placeholder indices.
- It rests on mutation-ordering details Fabric doesn't promise. One example is Android's
  `removeViewAt` quietly searching by tag when the index is wrong.

Reanimated's layout animations work at the same layer, so this is RN's standard position rather
than our invention. It is still the most fragile part.

Other inherited problems, each with a workaround:
- **`AnimatedPropsRegistry` drops nulls.** A null merged into a pending entry deletes the key
  instead of carrying the null. Workaround: the `RESET_VALUES` table in `graph.ts`, which has to
  match RN's defaults by hand.
- **Yoga takes a reordered child list as clean** when the styles match index by index.
  Workaround: reordered children are appended one by one.
- **Reflow fights the framework.** It lays out a copy of the tree to learn sizes. It casts props
  with `static_cast`, gated on a trait, because RTTI doesn't match across libraries. It relies on
  `ShadowNodeFamily`'s parent link, which is set once. It uses a thread-local flag during
  synchronous commits. Each piece is defensible, but together they are the hackiest part.
- **Placeholder tags come from a fixed range** (`0x40000000` up), never checked against RN's
  tags.

## Accidental, and ours

1. **Several unordered channels into native.** Transition state reached native four ways:
   - the JS commit (`completeRoot`);
   - the UI graph's op queue, flushed on the UI runtime;
   - TurboModule calls keyed by tag (`setLayoutTransition`, `setSharedTransitionStart`,
     `setTransitionOverlay`);
   - the graph's `drive` op (progress).

   Nothing ordered these against each other, so each feature grew an ordering patch:

   | Patch | Ordering problem it works around |
   |---|---|
   | layout config sent `afterCommit` | the animator's delegate had to be registered after the reparenting delegate |
   | overlay registered before its commit, inserts into a new overlay deferred | a first flight in the commit that makes the overlay |
   | `armedAt` for progress | the reset to 0 can arrive after the commit mounts |
   | `queueMicrotask` in `startExit` | it must run after the old owner's disposals |

2. **Side effects at module load, plus Metro's inline requires.** Prop handlers register when
   `transitions.ts` first loads, which can come after views that use the props were made. That
   brought in the replay walk in `registerPropHandler`, and it caused the "first shared flight
   isn't lifted" bug.

3. **The renderer keeps gaining animation state.** `HostNode` has `entering`, `entered`,
   `exiting`, `ghost`, `held`, `presenceMode`, `animStyle`, `uiKeys` and `overlay`. Some of it has
   to live there, since only the renderer sees removals.

4. **The C++ mutation rewriting had no automated tests.** It was the most fragile code and it was
   checked only by eye on the emulator. The JS tests use a fake Fabric that never runs it.

## Are we working at the right level?

- **Animating frames in C++ at the mount layer: yes.** The benchmark shows it (800 boxes: 26.6%
  UI-thread CPU against Reanimated's 76.4%). It's the only place that sees the old and new frames
  without laying out again.
- **Moves across parents and the overlay: right outcome, tense layer.** We get it by misleading
  Fabric about the native tree. The alternatives are worse: a native overlay outside React would
  skip Fabric's mount items, and moving the node in JS changes layout for the whole flight. So
  the approach stays, but as one subsystem with one model of where native views are.
- **Reflow: right meaning, wrong layer.** The honest place for an animated size is inside
  layout, and we fake it with a commit per frame. It stays as an opt-in for a few views, marked
  experimental.

## Would patching Fabric help?

The main cost isn't lines of code. The app uses RN 0.88.1's prebuilt Android library, so any
change to Fabric's C++ takes effect only if React Native is built from source. That means:
- a heavy build setup (NDK, CMake) and much slower clean builds;
- rebasing the patch on every RN release, about every two months, and `Differentiator.cpp`
  changes often;
- no cheap patches: a `patch-package` diff of `ReactCommon` does nothing with the prebuilt
  library.

| Problem | Fabric patch | Size (estimated) | Removes |
|---|---|---|---|
| The registry drops nulls (`AnimatedPropsRegistry.cpp`, `merge_patch`) | keep an explicit null in the pending merge | ~10 lines | `RESET_VALUES` |
| A family's parent is set once (`ShadowNodeFamily::setParent` asserts) | allow it to change on a move | 1–5 lines; other code reads `parent_` | "a moved view can't reflow" |
| Yoga takes a reordered list as clean | compare children by identity | ~10 lines | a 5-line workaround |
| Fabric can't reparent | have the differ emit Remove + Insert when a tag shows up under another parent | a few hundred lines in the 1,440-line differ, plus Android's mount layer | `Reparenting.cpp` (238 lines) |
| Overlay | a "mount this view under another parent" concept in the mounting coordinator and both platforms | large; unlikely to be upstreamed | little: the same placeholder logic would move into Fabric |
| Unordered channels | none | n/a | nothing: this one is ours |

Patching doesn't touch the biggest problem, and the patch that removes the most code is the
riskiest. So: no fork. Upstream the small fixes, keep the workarounds until a release has them,
and revisit only if we build RN from source anyway (for iOS work, say).

The registry fix is drafted at the end of this page as an upstream issue. It hasn't been filed.

## The plan, and what changed once the code was read

The recommendations were:
1. one channel per commit;
2. register prop handlers eagerly and drop the replay;
3. upstream the registry fix and delete `RESET_VALUES`;
4. merge the reparenting pass and `liftPass` into one pass over one model of the native tree,
   with C++ tests;
5. leave reflow, documented as experimental.

What was done (all of it, on Android; see docs/transitions.md, decisions 22–24), and where
reading the code changed the plan:

1. **Config travels inside the commit, as props.** On Android every prop a view gets is kept in
   C++ (`Props::rawProps`, under `RN_SERIALIZABLE_STATE`, which RN sets for Android). So the
   `layout` config and a shared transition's start are now native props of the view:
   `solidLayoutTransition` and `solidSharedFrom`. The animator reads them from the mutations of
   the very transaction they belong to. This removes `setLayoutTransition`,
   `clearLayoutTransition`, `setSharedTransitionStart` and `setTransitionOverlay`, the
   `afterCommit` send, the owner-cleanup bookkeeping and native's pending-start map.
   - The overlay is found the same way: the renderer marks it with a `nativeID`, and the
     pipeline spots its Create.
   - `armedAt` stays. Progress comes from the UI thread, which is a separate clock from commits
     by nature.
   - Cost: iOS doesn't keep raw props. There the config will need another path, such as a table
     filled synchronously by the prop handler before `completeRoot`. Reading config goes
     through one function, `transitionPropOf`, so only that changes.
   - Found while doing it: `rawProps` holds only what the latest update set, unless
     `enableAccumulatedUpdatesInRawPropsAndroid` is on. That's enough because Android pulls a
     transaction at every commit, but the AnimationBackend's commit hook replaces the raw props
     of views it animates, so a config change on such a view in the same commit is missed
     (docs/transitions.md, Limitations).
   - Later (docs/transitions.md, decisions 25 and 26): props didn't hold. Raw props lost a
     re-inserted view's config, and a typed-props View (SolidView) fixed that only for Views
     that had the prop from the start. The config is now a native table keyed by the node's
     ShadowNodeFamily, written by synchronous calls right after `createNode`, before the commit:
     any component, any time, both platforms. The AnimationBackend case above was read from the
     code; on the device the config survived.
2. **The replay stays.** With Metro's inline requires, "eager" would need every app to add a
   side-effect `import "@solid-native/animated"`. The replay is the generic fix for a module
   that loads late. The bug it caused was really the overlay's channel, which item 1 removes.
3. **The registry fix is drafted, not filed.** Filing an issue upstream is for you to decide.
   `RESET_VALUES` stays until RN ships a fix.
4. **One pipeline, owned by the renderer, instead of one merged pass.** The two passes are of
   different kinds: reparenting is stateless (one transaction), lifting keeps state across
   transactions. Merging them into one loop wouldn't make either simpler. What fixes the
   ordering and the "two informal models" problem is having one owner:
   - `MountPipeline` (`packages/renderer/cpp`) is the only `MountingOverrideDelegate`. Per
     transaction it runs the reparenting rewrite, then each registered stage (the animator),
     then the overlay lifts. The order is fixed in code, not by registration order.
   - The rewrites are header-only templates (`MountRewrites.h`) over a small traits type, with
     no React Native types, so they can be tested apart from RN.
   - The animator no longer touches the native tree's shape. It asks the pipeline to lift or
     land a view.
   - Tests (`packages/renderer/cpp/test`) run the rewrites against a fake native tree that
     behaves like Android's mount layer. They have hand-written cases and randomized sequences.
     They're built with the NDK and run on the emulator, since there's no host C++ compiler
     here (`npm run test:cpp`).
   - The tests found two ordering bugs in the reparenting rewrite, now fixed (docs/transitions.md,
     decision 24). Placeholder tags now come from the renderer's tag space (odd, ending in 3), not
     a fixed range.
5. **Reflow is marked experimental** in docs/transitions.md.

## Draft upstream issue: `AnimatedPropsRegistry` drops removed props

> **Title:** AnimatedPropsRegistry: a null for a removed prop is lost when merged into a pending
> entry
>
> `AnimatedPropsRegistry::update` merges each update's raw props into the surface's pending map
> with `folly::dynamic::merge_patch`. `merge_patch` follows RFC 7386: a null *deletes* the key
> from the target instead of storing the null. The pending map is drained only on React commits.
> So when an animation backend sends `{opacity: null}` to say "the animated value no longer owns
> opacity", and a pending entry for that node already exists, the key disappears from the
> pending entry. The main map keeps the stale animated value, and the next React commit
> re-applies it.
>
> **Repro:** animate `opacity` through the backend, then send null for it before a React commit
> drains the pending map. The view keeps the animated opacity after the next commit.
>
> In RN 0.88.1 that's `AnimatedPropsRegistry.cpp` line 48 (`currentRawProps->merge_patch`). The
> drain at line 86 is fine: there, deleting the key from the main map is what the null means.
>
> **Fix:** merge into the pending entry with a strategy that keeps nulls (`mergeDynamicProps(..., NullValueStrategy::
> Override)`, already used for raw props on Android), or apply the pending entry's nulls to the
> main map when draining.
