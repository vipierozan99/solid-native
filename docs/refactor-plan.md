# Plan: explicit lifecycles and state

From an architecture review (2026-12-06) looking for implicit state machines and lifecycles that
aren't written down. The design holds: the renderer's mirror, one commit per task, and the mount
pipeline with fixed stages. What's left is state spread across loose flags and parallel maps, and
the same fact recorded in two layers that can disagree. Each item below is a refactor that keeps
behavior, except where it names a bug it fixes.

Items 1 to 3 are native (Android only, checked on the emulator: `pnpm test:cpp` for the rewrites,
the Stack and Transitions demos for the animator). Items 4 to 8 are JS, checked with `pnpm test`.

## 1. LayoutAnimator: name the states, split `pull`

`pull` (packages/animated/cpp/LayoutAnimator.cpp) is one function of about 580 lines. A view's
lifecycle there is spread over seven containers (`configs_`, `sharedStarts_`, `families_`,
`animations_`, `flying_`, `sharedFlights_`, `reflows_`), and an `Animation` holds three implicit
state machines as loose fields:

- **What flies:** plain, morph, crossfade with a mounted partner, or crossfade with a kept partner.
  Encoded as `crossfade` + `morph` + `partner` + `partner.kept` + `descriptor`; `crossfade` always
  equals `partner.has_value()`.
- **What drives it:** its clock, a progress value, waiting for its screen's transition, or
  following it. Encoded as `config.progress` (-1, an id, or `kScreenProgress + tag`) +
  `screenDeadline` + `clock`.
- **Where it is:** in its parent or in the overlay (`flying_`), and whether it's a shared flight
  owed an end report (`sharedFlights_`).

Steps:
1. `Animation` gets `bool lifted` and `bool shared` in place of `flying_` and `sharedFlights_`. An
   animation that ends (or a shared start that never becomes one) reports its end in one place.
2. Drop `Animation::crossfade`: `partner` says it.
3. One `startFlight` for the three places a flight starts (an Insert from elsewhere, a shared start
   at its Insert, a shared start for a view already mounted), each of which repeats crossfade or
   morph, `scaledTo` or `withVisual`, and `lift` or `liftMounted`.
4. `pull` becomes named phases: collect the transaction's facts, plan starts, rewrite its
   mutations, step the frame, report ends.
5. **Bug: a dropped shared start never reports.** On the Insert path a start whose new parent has
   no origin is erased without an end, so JS keeps its source hidden (`hiddenFor`) until the
   arriving view goes. Every `setSharedStart` gets exactly one end report, whether it flew or was
   dropped.

## 2. One owner for "is this view in the overlay"

The animator kept `flying_` and `Partner::kept`; `OverlayLifts` keeps `lifted_` and `kept_`. Read
closer, the copies can't disagree harmfully: the animator always asks before the pipeline acts,
and the pipeline ignores a land of a view it didn't lift and a release of one it didn't keep. So
the fix is the contract, written and tested: requests are asks (`LiftRequests`, MountRewrites.h),
and what's lifted is `OverlayLifts`'s alone. The animator's own record shrinks to a flag on the
animation (item 1).

## 3. `OverlayLifts::rewrite` takes a struct

It takes ten positional arguments, several defaulted; `MountPipeline::pullTransaction` unpacks
`Requests` into them. Pass one `Rewrite` input (requests, overlay, offset and tag functions,
page-to-overlay vector). Tests in packages/renderer/cpp/test change with it.

## 4. HostNode presence, and layered transition styles

`host.ts` spreads a node's presence over `shadow`, `held`, `entering`, `entered`, `ghost`,
`animStyle`, and a `finished` flag inside each of `startEnter`'s and `startExit`'s closures. The
states are Unbuilt, Held (wait mode), Built, Entering, Live, Exiting (ghost), Detached.

**Bug: `animStyle` has three writers.** The entering animation, the exit animation and
`setTransitionStyle` (shared transitions hiding a node) each replace it. Showing a shared source
again clears an entering style still running; an exit's `setStyle` replaces the `opacity: 0` that
hides a departed shared view.

Steps: transition styles become layers (`enter`, `exit`, `hide`) merged in `applyStyle` (hide
last); `setTransitionStyle` only touches its own layer. The presence flags stay fields (the hot
paths read them), but `entered`/`ghost`/`held` are documented as one state with its transitions.

## 5. Delete the UI graph's unused layout/commit split

Native `apply` ignores `commit` and commits every update (SolidUIModule.cpp, `apply`), so the
split exists only for the test applier: `LAYOUT_PROPS` filtering in core.ts, the `layoutKeys` op
field and `Binding.layoutKeys`, `layoutProps`/`otherProps`, and the `commit` parameter of
`flush`/`apply`. Remove them and the tests that assert them.

## 6. The UI graph's lifecycle edges

- **Bug: the wrong animation stops.** `onFrame` (graph.ts) stops a finished cell `if
  (animating.has(cell))`; a finish callback that starts a new animation on the cell leaves it
  there, so the new one is stopped and reported finished. Compare the `Running` by identity.
- **Bug: a sequence's part gets `true`, then `false`.** A `set` inside a part's callback cancels
  from the part not yet advanced past. Advance before calling back.
- **Bug: writes after dispose.** `dispose` stops the animation, which runs the user callback,
  before deleting the node: a looping animation restarts on an orphan, and the frame loop never
  ends. Delete first, mark the cell disposed so writes do nothing, and don't let `reader`
  recreate a disposed id.
- **One watch primitive** for `toJS`, `watchUI` and `driveNative` (three copies in core.ts), with
  one no-owner policy (warn in dev) that gestures share.

## 7. No events after removal

Handlers stay on a node after Solid removes it. A view native keeps (a popped screen, a modal
closing) can still dispatch into handlers whose owner is disposed; components guard it each on
their own (`press.ts`'s `disposed`). The renderer drops a node's handlers when its owner is
disposed, so the rule lives in one place.

## 8. Smaller items

- **press.ts.** Seven flags and an untracked timer become a `phase` and one timer handle that
  `end()` clears. Bugs fixed: the delayed `onPressOut` of a quick tap lands after the next tap's
  `onPressIn`; an outer press isn't released after a successful inner press.
- **text-input.tsx.** Props go through `forward(props, …)` like the sibling components, instead of
  being copied once (a prop added later is ignored).
- **list.tsx.** A layout event is credited to the row bound when it was measured, not when it's
  handled; `heights` drops removed keys.
- **Gesture detectors.** Relations are diffed instead of rebuilt: mounting n `<Text onPress>` under
  the window's intercepting detector is O(n²).
- **dev-overlay.** Dismissal by error id, not count (a new error can stay hidden after
  `clearCompileErrors`).

## Progress

- **Items 1 to 3: done.** `pull` is a sequence of named steps over one `Pass`; `Animation`
  carries `lifted`, `shared` and `awaitingScreen`, and `crossfade` is gone. A shared start dropped
  at its Insert now reports its end; an animation that isn't shared but gains a dropped shared
  start no longer leaves its source hidden. Found while splitting it: a crossfade partner sent
  back during the transaction's rewrite was pushed onto the mutation list the loop was iterating
  (a reallocation would leave the loop's reference dangling); such Updates now wait in
  `Pass::appended`. `OverlayLifts::rewrite` takes `LiftRequests`, which `MountStage::Requests`
  extends. Checked: `pnpm test:cpp` (64052 checks, with a new test of the asks contract), and the
  Stack and Transitions scenarios on the emulator, whose transition counters match the build
  before the change exactly, and whose frame counts fall in the same range run to run.
- **Item 6: done.** The three bugs are fixed and tested (values.test.tsx): `onFrame` stops a
  cell's animation only if it's still the one that finished; a sequence moves to its next part
  before calling back the one that ended; `dispose` drops the cell first and marks it, so writes
  after it do nothing and `reader` can't bring the id back (the JS ref is marked too, through an
  inert reader). `toJS`, `watchUI` and `driveNative` share one `watch`. The no-owner policy is
  the renderer's `cleanupWithOwner` (module-scope.ts), used by animated and gestures, which warns
  once per package in dev, except at a module's top level. Found by it: the keyboard's shared
  values were made in a `createRoot` under the first caller's owner, so they went with that
  component; the root is now detached (`runWithOwner(null, …)`).
- **Item 4: done.** `HostNode.layers` holds `enter`, `exit` and `hide`, merged in `applyStyle` in
  that order; a layer's transform list is prepended to the one under it, a single transform
  replaces it. `setTransitionStyle` writes only `hide`; an exit clears only `enter`; an entering
  style no longer lands on a ghost. The presence states are written down at `HostNode`'s fields.
  Tested in presence.test.ts.
- **Item 7: done.** `HostNode.removed` (a ghost, or not under its root) and `dispatchEvent` drops
  events for removed nodes, the way React drops them for unmounted host views. Tested in
  events.test.ts.
- **Item 5: done.** `UIUpdate` is `[target, props]`; `apply` and `flush` lost the commit split,
  `layout-props.ts` and the bind op's `layoutKeys` are gone, and native `apply` takes one
  argument. Checked on the emulator: the scenario counters match, and the boxes bench animates.
- **Item 8: done.**
  - press.ts: `phase` (`idle`, `pressing`, `yielded`) replaces `pressing`/`yielded`, and the three
    timers sit in one record. A pending press out is cancelled when the next press begins (as
    RN's Pressability does) and on cleanup; `claimed` releases the outer press whenever this one
    made it yield. Both bugs have tests (pressable.test.tsx).
  - dev-overlay: Dismiss remembers the newest error's id; an error with a higher id shows the
    overlay again. Tested.
  - list.tsx: `heights` drops keys no longer in `each`, so departed rows don't skew the estimate.
    Tested. The measure-time key wasn't changed: a layout event handled after its row was
    rebound credits the old row's height to the new key, but the new row's own layout event
    corrects it (or the heights were equal), so it's transient.
  - text-input.tsx: uses `forward`. Its loop already copied descriptors, so this removes a
    duplicate; it didn't fix a bug (both read the keys once, at creation).
  - Gesture detectors send `configureRelations` only for handlers whose relations changed: n
    virtual children mounted one by one cost n calls, not n²/2. Computing the relations is still
    O(n) per change, in JS. Tested.

## Order

1, 2, 3 together (they touch the same state), then 6, 4, 7, 5, 8. Each item is its own change.

## iOS (not built or tested: no hardware)

Nothing here depends on Android. The mount pipeline's rewrites are platform-neutral templates; the
overlay copy for kept views (item 2) exists because Android keeps a view under a removal
transition, and iOS may not need it, but nothing in this plan makes that harder to drop.

Dropping events for removed nodes (item 7) means a Modal's `onDismiss` can't run once Solid has
removed the modal: on iOS, RN keeps the modal rendered until it's dismissed, and fires
`onDismiss` then (Android doesn't fire it). When iOS's Modal is built, it must dismiss before
removal, or call `onDismiss` from JS, not from an event to a removed view.
