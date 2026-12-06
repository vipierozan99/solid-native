# Layout transitions: spike results

A spike for open question 1 in docs/layout-animations-research.md. Can a React-free app
animate view frames with its own `MountingOverrideDelegate` next to React Native's delegates and
the AnimationBackend, and what does that cost? Spike code only, in the example app:
`android/app/src/main/jni/SolidLayoutSpike.cpp`, `src/LayoutSpike.tsx` (screen `layout`),
`scripts/layout-spike.mjs`, and a Reanimated version of the benchmark screen in
`react-bench/index.js`. Android emulator, release builds, RN 0.88.1, Reanimated 4.8.1.

**The spike is retired.** The product version is in docs/transitions.md
(`packages/animated/cpp/LayoutAnimator.cpp`). The spike's code was removed: see the commit
"Retire the layout spike" for the last version. The `layout` screen (`src/LayoutBench.tsx`)
and `scripts/layout-bench.mjs` now run the product's `boxes` and `moves` scenarios. The
reparenting pass (`packages/renderer/cpp/Reparenting.cpp`) stays as it was.

## What the spike does

- **Registration.** A delegate on each running surface's `MountingCoordinator`, registered when
  the screen calls `install()`, after React Native's own. The AnimationBackend's per-frame
  callback (`AnimationBackend::start`) is its tick.
- **Starting an animation.** When a commit changes a watched view's frame, through an `Update` or
  a same-transaction `Remove` + `Insert` (a keyed move), the delegate mounts the view at the frame
  that is on screen now, and records `{from, to, start}`.
- **Each frame.** While anything animates, the tick calls `ShadowTree::notifyDelegatesOfUpdates()`.
  That is a mount-only pull: no commit, no layout, no diff. In that pull the delegate appends an
  `Update(current, latest committed view with the interpolated frame)` for each animation. This
  is Reanimated's mechanism (research doc §2).
- **Interpolation.** A C++ ease-in-out with a fixed duration. The spike measures the mount path,
  not the UI graph.

## Answers

| Question | Answer |
|---|---|
| Does our delegate see a clean mutation stream? | Yes. JS commits arrive on the JS thread as the diff's mutations. UI-value commits (AnimationBackend) arrive on the main thread, one `Update` per frame with the props changed and the frame unchanged. A keyed reorder in `<For>` arrives as an `Update` (frame changed) for each moved row, plus a `Remove`/`Insert` of the same tags. |
| Can it animate frames? | Yes. The box's width and position, and the rows' moves, pass through intermediate frames and settle exactly on the target. |
| Do other commits during a transition break it? | No. JS recolored the box every 250 ms, and a UI value pulsed a sibling's opacity every frame, during the transitions. The colors changed and the frame kept animating. |
| What does it cost? | With 800 views animating at once, the tick took 1.9 ms per frame on the main thread, the delegate's own work 0.33 ms of that. Reanimated's layout animations on the same screen: 14 ms (see below). |

## Findings to design around

- **A watched view must form a stacking context (`collapsable: false`).** Fabric's flattening
  mounts the children of a view that doesn't form a stacking context into the nearest ancestor
  that does. A row with only a background color is a native view, but its `Text` (a `Paragraph`)
  was a sibling of the row under the root. Animating the row's frame left each label at its final
  position while its row slid. With `collapsable={false}` the label stayed 45 px below its row's
  top in every frame. The product should set it on every node with a `layout` config, as
  `@solid-native/animated` already does for nodes with UI-owned style keys.
- **Frames are relative to the native parent, not the JS parent.** All the rows were children of
  the root (tag 1) even though their JS parent was a container `View`. Frame diffs are fine as
  long as the native parent doesn't change; a move across native parents needs coordinates
  converted.
- **The `Remove` in a move carries the new frame.** For a moved row, the diff emits the
  `Update(old → new)` before the `Remove`, and the `Remove`'s view already has the new frame. The
  start frame has to come from the `Update` or from the delegate's own record of what's on
  screen, not from the `Remove`.
- **Android only emits a layout instruction when `old.layoutMetrics != new.layoutMetrics`**
  (`FabricMountingManager`). So every patched mutation must use what's on screen as its old view,
  not the shadow tree's view.
- **Fixed along the way: a JS commit could bring back the layout from before the surface was
  measured.** On this screen, a JS commit in the first 250 ms (the `anim` scenario's recolor) left
  the screen's root `View` shrink-wrapped (112 dp wide) until a commit changed layout. The cause:
  - When the surface is measured, React Native commits the new size from Android's main thread
    (`SurfaceHandler::constraintLayout`). Fabric only updates the ShadowNodes JS holds for
    commits on the JS thread, so the renderer's nodes keep the old layout.
  - A JS commit that changes no layout passes those clean nodes back as the root's children.
    Yoga keeps the root clean (`updateYogaChildren`), skips layout, and the old layout shows.

  The renderer's C++ module now registers a commit hook (`ConstraintsHook` in
  `packages/renderer/cpp/SolidNativeModule.cpp`). It dirties the root of the first JS commit
  after the surface's layout constraints changed. Before the fix, three launches of the `anim`
  scenario all showed the screen shrink-wrapped at 1.2 s; after it, all three were full width.

## Cost

`node scripts/layout-spike.mjs`: n boxes in a wrapping row whose width toggles between 10 and 16 dp
every second, so every box moves. Each toggle starts an 800 ms transition for every box: the
spike's (solid) or Reanimated's `LinearTransition` with the same easing (react). `off` is the same
screen without transitions. 8 s windows. Times in ms, p50/p90. `dropped` counts the 200 ms idle
gap in every second too, so ~25% is the floor.

| app | n | dropped | frame | anim | ui | CPU ui | CPU process |
|---|---|---|---|---|---|---|---|
| solid | 50 | 26.5% | 16.9/17 | 0.5/0.6 | 1.4/1.9 | 6.3% | 14.5% |
| react | 50 | 29.5% | 16.9/17 | 4.7/5.4 | 5.7/6.8 | 24% | 31.2% |
| solid | 200 | 26.4% | 16.9/17 | 1.1/1.3 | 3.0/4.1 | 12.8% | 24.4% |
| react | 200 | 27.5% | 16.9/17 | 5.8/6.6 | 6.8/7.7 | 31.3% | 40.8% |
| solid | 800 | 25.6% | 16.9/23.1 | 2.3/3.0 | 6.5/8.2 | 29% | 42.5% |
| react | 800 | 37.1% | 33.6/50.3 | 14.3/16.1 | 29.5/37.1 | 77.7% | 100.2% |

The spike's own counters per frame (tick = the whole `notifyDelegatesOfUpdates`, pull and mount
included; pull = the delegate's `pullTransaction`):

| n | tick avg (max) | pull avg (max) |
|---|---|---|
| 50 | 0.34 ms (1.4) | 0.04 ms (0.6) |
| 200 | 0.88 ms (1.6) | 0.13 ms (0.3) |
| 800 | 1.94 ms (5.7) | 0.33 ms (3.4) |

**This isn't a like-for-like comparison of the two libraries.** Reanimated steps every layout
animation in a worklet: `withTiming` per view, then `_notifyAboutProgress` from JS to C++ for each
view each frame. The spike interpolates in C++. What it shows is that **the mount path itself**
(an empty pull and one `Update` per view per frame) is cheap: about 2 µs per animating view in
the pull, and about 2.4 µs per view for the whole tick at 800. Most of Reanimated's cost is in
stepping animations per view on the UI runtime. The design consequence:
- Step layout transitions in C++: port the closed-form springs, timing and easing from
  `src/animations.ts`.
- Or step them from one worklet call per frame for all views, not one per view.
- Keep `pullTransaction` free of per-view JS calls.

## Round 2: retargeting, nesting, moves across parents, entering and exiting

Scenarios `retarget`, `nested`, `reparent` and `presence` of the `layout` screen. The spike can
trace a view's frames (`trace(shadowNode)`, logcat `trace #tag t=… frame=…`).

**Retargeting.** A box with 1 s transitions whose layout toggles every 400 ms:
- All 9 toggles retargeted the running transition from the frame on screen, with no jumps: at
  most 6.1 dp per frame, and a frame at most every 17.2 ms.
- It settled exactly on the last target.
- The spike restarts an eased curve from rest at each retarget, so the box visibly stops and goes
  again. The real thing has to carry the velocity into the new animation (springs, as
  `withSpring` already does when it replaces an animation).

**Nested views.** A watched box inside a watched box (both `collapsable={false}`), both changing
layout in one commit:
- They compose. The inner box's frame is relative to the outer one, so it rode along with the
  outer box's move and resize while animating its own offset, and stayed inside the outer box
  in every screenshot.
- An unwatched child of the outer box (a centered red bar) jumped straight to its final position
  relative to the outer box. It was off-center while the outer box grew, and jumped 288 px up
  when the inner box's margin went away.
- That's the cost of animating frames rather than layout (research doc §1, pattern 1). Animate
  such children too (`layout` on them), or use the opt-in reflow mode.

**Moves across native parents. Found as a renderer bug, now fixed by moving the native views:**
- Moving a committed node to another parent (the same element shown in one column, then the
  other) produces `Remove` + `Delete` + `Create` + `Insert` of the same tag in one transaction,
  for the node and every node under it. Fabric's diff only matches children within one parent;
  its only reparenting is for view flattening. React never reuses a tag across parents, so it
  never hits this.
- Android reorders mount items and runs every `Delete` last (`FabricMountingManager`, unless the
  flag `disableMountItemReorderingAndroid` is on), so it deleted the view it had just created.
  The box stayed in the old column, logcat showed "Unable to find viewState for tag 4", and on
  the next move it disappeared. With the flag on, the move worked, but the native view was
  destroyed and recreated: one blank frame, and its native state lost. iOS would recycle the
  deleted view.
- **The fix: `packages/renderer/cpp/Reparenting.cpp`, a `MountingOverrideDelegate` the
  renderer registers first on every surface.** For each tag with both a `Delete` and a `Create`
  in a transaction, it:
  - drops both, and mounts an `Update` from the old view to the new one in place of the
    `Create`;
  - keeps the `Remove` from the old parent and the `Insert` into the new one;
  - drops the `Remove`s and `Insert`s under a moved view whose children didn't change.

  Where the `Insert` comes first, it moves the old parent's `Remove`s ahead of it (more below).
  The native views are moved, not recreated, with no flag.
- **Order.** The diff emits each parent's `Remove`s (old indices, descending) before its
  `Insert`s. But a parent that the diff visits earlier gets its `Insert` before a later
  parent's `Remove`. Removes run in descending order of old index, so they can all run early,
  together, before anything is inserted into that parent. The pass checks for that and counts a
  warning otherwise. A parent left with no children is diffed before the rest, so the simple
  two-column move never needs the reorder; a column with a child of its own does.
- **Checked on device** (`moves` scenario):
  - A card holding a horizontal ScrollView scrolled to 200 and three bars moved six times:
    - between two columns, in both directions (one with the Removes reordered);
    - into a column created for it, and out of it as that column was removed;
    - with its bars reordered in the same commit;
    - next to a wrapper that loses its native view to flattening on odd steps and gets one back
      on even ones.
  - The scroll offset survived every move, so the views were moved, not recreated.
  - The bars and the wrapper's children landed in order.
  - No soft exceptions or MissingViewState in logcat.
  - A move of the card (32 views) went from 121–133 mutations down to 4–24.
- **The `reparent` scenario now animates** all four moves across parents without the flag, and
  without the blank frame. The box does disappear for two frames at the start of each move
  into the left column. That's z-order: it's now a child of the left column, starting where the
  right column is, and the right column is drawn over the left one's children. Moves into the
  right column stay visible. A moving view that must stay on top needs to be drawn in an
  overlay (research doc, pattern 3).
- **Fresh tags aren't needed** within a surface. They would still be needed to move a node to
  another surface: its ShadowNode's surface is fixed. Nothing does that today (Modal is in the
  same surface), so `build()` in `packages/renderer/src/host.ts` throws a clear error instead.
  Tests: `packages/renderer/test/reparent.test.ts`.
- **The spike's start frame for a move across parents** comes from the two parents' committed
  positions. That's wrong while a parent is itself animating: the real thing needs the
  positions on screen.

**Entering and exiting** (design A and B in the research doc). An experimental `exiting` prop in
the renderer (`packages/renderer/src/host.ts`, `startExit`; tests in
`packages/renderer/test/exit.test.ts`):
- **When Solid removes a node with `exiting`:**
  - The renderer measures its last committed frame (Fabric's `measure` answers synchronously).
  - It keeps the node as a ghost, restyled `position: absolute` at that frame with margins
    removed, so its siblings reflow at once.
  - It calls the handler with `{ node, frame, setStyle, done }`. `done` unmounts the ghost.
- **Ghosts are invisible to Solid.** `getFirstChild` and `getNextSibling` skip them. Solid's
  reconciler walks children to clear a list, and would otherwise remove the ghost or loop on it.
- **The handler runs in a microtask under an owner of its own**, disposed at `done`. That's
  after the flush's disposals, whose cleanup unbinds the node's UI-thread keys, and still before
  the task's commit.
- **Solid 2's dev build forbids making that owner inside the render effect** that removed the
  node. Release builds don't check, so this only showed up in the unit tests.
- **On the device** (`presence`, rows removed and added every 1.2 s):
  - A removed row stayed in place and shrank and faded out: `opacity` and `scale` UI values, with
    `withTiming`'s callback calling `done` through `scheduleOnRN`.
  - Meanwhile the rows below slid up into its space through the spike's layout transitions,
    drawn over the ghost.
  - Added rows faded and slid in from the left: UI values started at mount, with no renderer
    support needed.
  - All 15 layout transitions finished, and the list ended with the expected rows.

## Not covered

- **iOS**, the layout transitions and the reparenting pass alike. Nothing is deleted, so nothing
  is recycled, but iOS checks mutation order in debug builds.
- **A row re-added while its ghost exits.** Solid makes a new node, so the ghost just finishes.
  Reversing the exit, as SwiftUI and Svelte do, would need the owner kept paused rather than
  disposed.
- **Exits whose parent is removed too.** The ghost goes with its parent.
