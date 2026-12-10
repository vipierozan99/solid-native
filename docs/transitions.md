# Transitions

Four props from `@vipierozan99/solid-native-animated` animate the structure of the UI:
`layout` animates a view's frame changes, `entering` and `exiting` animate a view in and out as
Solid inserts and removes it, and `sharedTransitionTag` flies a view from where another view with
the same tag was. This page covers the API, how it works, the design decisions and their
alternatives, limits and cost. Built and checked on Android; iOS isn't built.

The API follows Reanimated's builders, so code ports across.

```tsx
import { FadeInLeft, FadeOutRight, LinearTransition } from "@vipierozan99/solid-native-animated";

<For each={items()}>
  {(item) => (
    <View
      layout={LinearTransition.springify({ damping: 18, stiffness: 180 })}
      entering={FadeInLeft.duration(250)}
      exiting={FadeOutRight.duration(250)}
      style={styles.row}
    >
      <Text>{item.title}</Text>
    </View>
  )}
</For>
```

The example app's Transitions demo (`apps/example/src/TransitionsDemo.tsx`, Playground →
Transitions) has five tabs:
- a list;
- an accordion with every layout mode;
- shared tiles;
- a card that a drag opens and closes (`.progress`);
- the three `presenceMode`s side by side.

## API

### `layout`

`layout={LinearTransition}`: when a commit changes the view's frame, the view animates there from
where it is on screen. This covers a new size or position, a keyed `<For>` reorder, and a move to
another parent.

| builder | does |
|---|---|
| `LinearTransition` | 300 ms timing, ease in-out quad (`withTiming`'s default) |
| `.duration(ms)` | a timing of `ms` |
| `.easing(Easing.out(Easing.cubic))` | an easing from `Easing` (see "Easings" below) |
| `.delay(ms)` | waits `ms` before a fresh start, but not on a retarget |
| `.springify(config?)`, `.damping()`, `.stiffness()`, `.mass()` | a spring with `withSpring`'s parameters |
| `.position()` | animates the origin only; the size snaps |
| `.reflow()` | animates the size through layout: children and siblings lay out again each frame (experimental) |
| `.overlay(on = true)` | a view moving to another parent flies in the surface's overlay, above everything (default on) |
| `.progress(value)` | follows a UI value (0 → 1, such as a gesture's progress) instead of a clock |

The three modes:
- **frame** (default): the origin and size animate, and children keep their final layout. A
  growing card shows its final content at once, clipped or stretched. This is the cheap mode: no
  layout per frame.
- **position**: the size snaps and the origin animates. Use it for content that mustn't stretch,
  such as text or images.
- **reflow** (experimental): the size animates through Yoga. Each frame commits a pinned size and lays the tree
  out again, so the content rewraps and siblings follow exactly (accordions). It costs a commit
  and a layout per frame for each surface it runs on, so keep it to a few views. The origin
  animates as in position mode.

The view gets `collapsable: false`: it needs a native view of its own.

**Overlay.** A view that moves to another parent, and a view arriving in a shared transition, is
lifted while it flies. It goes into a view the renderer keeps over the whole surface, as its last
child, so it draws above everything, outside its parents' clipping. A placeholder holds its index
in the new parent, and it lands there when the animation ends. `.overlay(false)` keeps it in its
parent.

**Progress.** `.progress(value)` drives the transition from a UI value instead of a clock. The
view sits between where it was and where it goes, at that fraction, through `.easing` if there
is one. The transition ends when the value reaches 1. A frame change while it's partway keeps
the view where it is. Typical use is a gesture that flips the state when it starts and drives the
value. Values set before the transition began don't count, so set the value to 0 when the
gesture starts:

```tsx
const progress = createUIValue(1);
const drag = createPanGesture({
  onActivate: () => { "worklet"; progress.set(0); scheduleOnRN(toggle); },
  onUpdate: (e) => { "worklet"; progress.set(Math.min(Math.abs(e.translationY) / 200, 1)); },
  onDeactivate: () => {
    "worklet";
    if (progress() > 0.4) progress.set(withTiming(1));
    else progress.set(withTiming(0, {}, (done) => { "worklet"; if (done) scheduleOnRN(toggle); }));
  },
});
<GestureDetector gesture={drag}>
  <View layout={LinearTransition.progress(progress)} style={{ height: open() ? 320 : 100 }} />
</GestureDetector>
```

To cancel, run the value back to 0, then flip the state back. At 0 the view is already where it
started, so the reverse transition ends at once.

### `entering` and `exiting`

| presets | |
|---|---|
| `FadeIn`, `FadeInUp`, `FadeInDown`, `FadeInLeft`, `FadeInRight` | opacity from 0 to the view's own opacity, plus a 25 dp offset |
| `FadeOut`, `FadeOutUp`, ... | the reverse |
| `SlideInLeft`, `SlideInRight`, `SlideInUp`, `SlideInDown` | from off the window |
| `SlideOutLeft`, ... | to off the window |
| `ZoomIn`, `ZoomOut` | scale from 0 to 1, and from 1 to 0 |

Builders:
- `.duration(ms)`, `.easing(fn)`, `.delay(ms)`;
- `.springify(config?)`, `.damping()`, `.stiffness()`, `.mass()`;
- `.withCallback((finished) => ...)`, which runs on JS;
- `.progress(value)`, which follows a UI value (0 → 1) instead of a timing, and ends at 1. An
  exit that follows a gesture can't be undone: Solid has already removed the view.

**Presence.** A parent's `presenceMode` prop decides how its exiting and entering children share
it:

| `presenceMode` | an exiting child | a new child |
|---|---|---|
| `popLayout` (default) | leaves the layout at once (pinned `position: absolute`); siblings move up | mounts and enters at once |
| `sync` | stays in the layout until its exit ends | mounts and enters at once, beside it |
| `wait` | stays in the layout until its exit ends | waits until every exit in the parent has ended, then mounts and enters |

```tsx
<View presenceMode="wait">
  <Show when={step()} keyed>
    {(s) => <View entering={FadeIn} exiting={FadeOut}>...</View>}
  </Show>
</View>
```

- **Keyframes.** `new Keyframe({...})`, as Reanimated's: style values by percent of the
  duration (0 to 100, or `from` and `to`), each with the `easing` of the segment that ends there.

  ```tsx
  const pop = new Keyframe({
    0: { opacity: 0, transform: [{ rotate: "-180deg" }, { scale: 0.2 }] },
    60: { opacity: 1, transform: [{ rotate: "20deg" }, { scale: 1.15 }], easing: Easing.out(Easing.cubic) },
    100: { transform: [{ rotate: "0deg" }, { scale: 1 }] },
  }).duration(700);
  <View entering={pop} />;
  ```

  - Values are numbers, angles (`"45deg"`, `"1rad"`) or colors; a key keeps one kind.
  - A key holds its last value after its last keyframe. One missing at 0 starts from the view's
    own value: its style, else 1 for `opacity` and scales and 0 for other transforms. (Reanimated
    throws there.)
  - Transforms apply in the order they first appear.
  - Builders: `.duration(ms)` (default 500), `.delay(ms)`, `.withCallback()`, `.progress(value)`.
    Time is linear; only the keyframes' easings shape it.
- **Custom transitions.** `createTransition(({ window, style, frame }) => ({ opacity: [0, 1],
  translateY: [40, 0] }))` builds one. It animates `opacity`, `translateX`, `translateY`,
  `scale`, `scaleX` and `scaleY` from one value to the other. Entering ranges should end at the
  view's own values (`style`), and exiting ones start from them.
- **Lower level.** The props take any function of the renderer's context:
  - `EnterContext`: `{ node, style, setStyle, done }`.
  - `ExitContext`: `{ node, frame, style, setStyle, done }`.

  `setStyle` lays a style over the view's own. In that style a `transform` goes before the view's
  own transforms, and UI values work. `done()` ends the transition: for an entering view its own
  style shows again; for an exiting one the ghost is unmounted.

### Shared transitions

```tsx
<View sharedTransitionTag={`photo-${id}`} />            // in the grid
<View sharedTransitionTag={`photo-${id}`}               // in the detail view
      sharedTransitionStyle={LinearTransition.springify({ damping: 16 })} />
```

A view mounted while another with the same tag is on screen flies from that view's rect, and
that view is hidden until the flight lands, as in Reanimated: only the flying view shows. It
also flies when the other view was removed in the same commit, as in a swap. When the newer
view goes away while the older one is still mounted, the older one flies back from where the
newer one was. `sharedTransitionStyle` takes a `LayoutTransition`. The default,
`SharedTransition`, is 350 ms with ease in-out.

The flying view morphs from its counterpart: its opacity, background color and corner radii go
from the counterpart's to its own. With `.crossfade()`, both views fly instead, each scaled to
the flight's rect (its content scales, as on the web). The view fades in over its counterpart,
which stays as it is until the last fifth of the flight, as Material's container transform
fades in.

In a navigation stack (`@vipierozan99/solid-native-navigation`):
- A tag matches only within one screen, and between the two screens of the latest push or pop.
  Pushing a third screen flies from the second, not the first.
- A flight between two screens follows the screen's transition (its progress, not the style's
  duration and easing), and crossfades unless its style sets `crossfade` either way.
- The overlay draws above modals in the stack too.

`<SharedTransitionBoundary>` (from core or animated) makes tags below it match only each other.

### Easings

Layout transitions run in C++, so their easing has to be described, not called. `Easing.linear`,
`quad`, `cubic`, `sin`, `circle`, `exp`, `ease`, `bezier(...)`, `out(...)` and `inOut(...)`
carry a description (`__easing`). A custom worklet easing throws when passed to a
`LayoutTransition` builder. Entering and exiting transitions run on the UI graph, so they take
any worklet easing.


## How it works

- **The mount pipeline**: `packages/renderer/cpp/MountPipeline.h`, the renderer's only
  `MountingOverrideDelegate`. Per transaction, in a fixed order:
  1. moves across parents keep their native views (`keepMovedViews`, `MountRewrites.h`);
  2. each stage runs: the animator (`LayoutAnimator`, from `@vipierozan99/solid-native-animated`);
  3. views fly in, and land from, the surface's overlay (`OverlayLifts`, `MountRewrites.h`).

  The rewrites are templates over a small traits type, with no React Native types, tested
  against a fake Android mount layer (`packages/renderer/cpp/test`, `npm run test:cpp`).
- **`layout`**: `packages/animated/cpp/LayoutAnimator.cpp`, a stage of the pipeline.
  - The config is set from JS before the commit it's for (`setTransition`, a synchronous call
    on the SolidUI module) and kept by the node's ShadowNodeFamily while the node lives
    (decision 26). In each pull, an Update that changes a configured view's frame is mounted at
    the frame on screen, and an animation starts towards the new one. So is a Remove + Insert of
    the same tag. The start frame comes from the Update, or from the animator's record of what's
    on screen (a move's Remove already carries the new frame).
  - Android mounts a layout change only when the old and new layout metrics differ, so every
    rewritten mutation uses the frame on screen as its old view.
  - Frames are relative to the native parent, which can differ from the JS parent.
  - Each frame, the AnimationBackend's frame callback asks the animating surfaces for a
    mount-only pull (`notifyDelegatesOfUpdates`: no commit, no layout, no diff). The pull then
    appends an Update for each view's next frame.
  - Animations are stepped in C++: closed-form springs, timing, and the described easings.
  - `layout` sets `collapsable: false` because Fabric mounts the children of a flattened view
    into the nearest ancestor with a native view, so they wouldn't move with it.
  - Configured views nest: each animates its own frame. A child without `layout` jumps to its
    final place inside its moving parent.
- **Reflow** (experimental): the animator is also a `UIManagerCommitHook`.
  - On each React commit it lays out a copy of the tree to learn the view's natural size, then
    pins the view's Yoga size (width or height, with min and max) to the animation's current
    value.
  - Each frame commits the next pinned size from the UI thread. The last commit puts back the
    view's own size, taken from its React props.
  - The pinned clones never become JS's shadow node references (`runtimeShadowNodeReference =
    false`). With RN's `updateRuntimeShadowNodeReferencesOnCommit`, a React commit points JS's
    references at the nodes it commits, and React clones a view's next version from its
    reference. A pinned reference would carry the pin into every later commit, so the view
    could no longer change size.
  - A size change under a pixel doesn't start a reflow: it's layout's rounding (a view that
    moves can round to another size).
  - Configured views that a reflow frame moves follow it: their animations shift by the same
    amount instead of retargeting every frame.
- **`entering` and `exiting`**: in the renderer (`packages/renderer/src/host.ts`).
  - The entering handler runs synchronously, at the view's first insertion and under its owner.
    The style it sets goes into the first commit, so nothing shows before it.
  - An exiting view stays in the tree as a ghost, pinned `position: absolute` at its last frame,
    until its handler calls `done()`. Solid doesn't see ghosts (`getFirstChild` and
    `getNextSibling` skip them); otherwise its reconciler would remove them or loop on them.
  - The exit handler runs in a microtask, under an owner of its own: after the flush's disposals
    and before the task's commit. Solid 2's dev build forbids making that owner inside the render
    effect that removed the node.
  - The presets drive one progress UI value (0 → 1), with a `createUIMemo` per style key
    (packages/animated/src/transitions.ts).
- **Shared transitions**: in JS, before commits.
  - A view with a tag that isn't committed yet measures its counterpart's committed rect
    (`HostNode.measureCommitted`), or takes the rect of one removed in the same flush. It gives
    native that rect, in page coordinates, with the config (`setSharedStart`), right after the
    view's `createNode`. Native takes each start once.
  - On its Insert, the animator converts the rect to the new parent's coordinates and animates
    from there. A view already mounted (a counterpart flying back) starts in the same pull. It
    is placed by its page origin less its native parent's (`Requests::nativeParent`): Fabric
    flattens views that only lay out, so the native parent can be an ancestor of the shadow one.
  - JS passes the counterpart's shadow node with the start. Native reads its props from its
    Update's or Delete's old view in the transaction (JS may hide it in the same commit), else
    from the tree.
  - Morph: a fifth channel (progress, 0 to 1) interpolates the props that differ; each frame's
    Update carries props cloned through the component's `cloneProps`, over the view's own raw
    props (decision 28). A counterpart deleted in the transaction (a popped screen's) gets an
    Update to opacity 0 before its Delete: react-native-screens keeps drawing a popped screen's
    views for its exit, and JS can't change them any more.
  - Crossfade: the counterpart flies too, in the overlay. A mounted one is lifted and lands back
    with its props as on the tree. One Fabric deletes in the transaction is kept as copies
    (decision 29). A flight that ends early puts its counterpart back, or releases the copies.
  - Scope: each tag's node reads `SharedTransitionScopeContext` under its owner (decision 31).
  - A flight that starts in a transaction that creates or deletes an `RNSScreen` follows its
    screen's progress (decision 30).
- **Overlay**: `OverlayLifts` in the pipeline, after the stages. The animator asks for a view to
  be lifted when its flight starts, and landed when it ends.
  - The renderer keeps one overlay view per surface (`surfaceOverlays()`): absolute, filling the
    root, `pointerEvents: "none"`, always the root's last child, with `nativeID`
    `__solidTransitionOverlay`. The animated package creates it once a transition prop is used;
    the pipeline spots its Create by the nativeID.
  - An Insert that starts a flight (a new parent, or a shared start) is rewritten. A placeholder
    is created (a plain View, fresh tag, empty frame) and inserted at the view's index. The view
    is inserted into the overlay, with its frame shifted from the parent's coordinates to the
    overlay's.
  - The pass tracks the placeholder's index through later Inserts and Removes in that parent.
    Frame Updates go to the overlay, shifted. A Remove or Delete of the lifted view takes it out
    of the overlay, and the placeholder goes with it.
  - When the animation ends, the view leaves the overlay and the placeholder goes. The view is
    inserted back at the placeholder's index.
- **Progress**: the graph's `drive` op is a watcher whose values go to native
  (`UIApplier.progress`, then `LayoutAnimator::setProgress`), not to JS.
  - A node using `.progress(value)` starts one drive under its owner, and its config names the
    drive's id.
  - Channels track `from + (to - from) * p` instead of stepping a clock. A retarget at progress
    `p` sets `from = (current - target * p) / (1 - p)`, so the view stays where it is.
- **Presence**: in the renderer.
  - `popLayout` pins the ghost (decision 10). `sync` and `wait` don't pin it.
  - `wait` holds back the parent's new children: a `held` child isn't built. Solid inserts a
    replacement before it removes what it replaces, so the exit holds the parent's children that
    have no ShadowNode yet. A child inserted while a ghost exists is held at insertion. The
    entering of a new child in a `wait` parent is deferred to just before the commit.
  - The last ghost's `done` releases the held children and runs their enterings.

## Decisions

Each entry gives what was chosen, why, and the alternative.

1. **Layout transitions are stepped in C++, not in worklets.** Stepping each view's animation in
   a worklet is most of Reanimated's cost ("Cost").
   - Cost of this choice: easings must be described (decision 2), and custom curves aren't
     supported.
   - *Alternative:* step every view from one worklet call per frame. That would allow any
     easing, for one JS-runtime call per frame.
2. **Custom easings are refused for `layout`**, with an error that says why.
   - *Alternative:* sample the easing on JS into a lookup table sent with the config: 64 samples,
     linear interpolation.
3. **The config reaches native before the view's first commit** (decision 26), so the commit
   that changes a view's frame already finds its config. The mount pipeline (decision 22) fixes
   the order of the rewrites within a transaction.
4. **Retargeting.** A timing restarts from where the view is, at speed 0, for the full duration.
   A spring keeps its velocity. The delay applies only to a fresh start. Restarting an eased
   curve from rest instead visibly stops and goes.
   - *Alternative:* scale the remaining timing duration by distance (iOS-like).
5. **Frame mode is the default.** Children snap to their final layout and the view's frame
   animates, as in Reanimated's `LinearTransition`, Core Animation, Android's `ChangeBounds` and
   RN's `LayoutAnimation`: one layout, then interpolated frames, which retarget naturally.
   - `position()` (for content that mustn't stretch) and `reflow()` (a real layout every frame,
     as Compose's `animateBounds`) are opt-in.
6. **Reflow pins Yoga sizes through its own commit hook, not through the AnimationBackend's
   registry.** The registry can't forget a prop reliably (decision 11), so pins would stay
   forever.
   - The hook lays out a copy of the tree on each React commit while any view on that surface is
     in reflow mode. That's a second layout per commit; Yoga's caches make it O(dirty).
   - *Alternative:* JS animates `height` as a UI value from a native size-changed notification.
     That's simpler, but it adds a frame of latency, and the first frame shows the final size.
7. **Reflow commits mount synchronously, and a thread-local flag marks their pulls.** That's how
   other configured views tell "moved by a reflow" (follow) from "a new target" (animate).
   - If a platform pulled asynchronously, those views would chase instead: retargeting each
     frame, lagging but correct. Android pulls synchronously
     (`Scheduler::uiManagerDidFinishTransaction`).
8. **Entering runs synchronously at the first insertion, under the view's owner.** Its UI values
   then live as long as the view, and its start values are in the first commit. That means no
   opacity-0 frame and no "restore if finished early" hack.
   - Re-inserting a view (a move) doesn't run entering again.
9. **Entering and exiting style is laid over the view's own.** The animation's transform goes
   before the view's own transforms (`[...anim, ...own]`), so a `ZoomIn` scales a rotated view
   around its center.
   - An exit starts from the view's own style. It doesn't continue an entering animation that's
     still running.
   - *Alternative:* continue from the presented values, which needs reading UI values back.
10. **Exits are ghosts in the renderer**, pinned `position: absolute`. The renderer owns the
    tree, so it keeps the removed node. Reanimated, under React, has to infer exits from
    Fabric's mutations (a Remove with a Delete), hold them back, and shift every later index in
    the diff. Ghosts stay at their index: re-appending them at the end of the parent would change
    their z-order. Siblings reflow at once (Motion's `popLayout`); `presenceMode` offers the
    others.
    - *Alternative:* keep the ghost in the flow until it ends, so siblings move when it's gone.
      That's `presenceMode="sync"` (decision 21).
11. **A UI-owned style key that is removed is set to an explicit default, not null**
    (`RESET_VALUES` in `packages/animated/src/graph.ts`). This applies, for instance, when an
    entering view's own style takes over at `done()`.
    - The AnimationBackend's registry keeps UI updates in a pending map that only a JS commit
      drains. A null merged into an existing pending entry deletes the key there instead of
      carrying the null on. The main map keeps the old value, and the next JS commit restores it:
      a row whose first frame had opacity 0 would stay invisible.
    - Keys without a default still send null and can hit the same bug.
    - *Alternative:* fix `AnimatedPropsRegistry::update` upstream so a null survives the pending
      merge. That would be the real fix (drafted in docs/upstream-issues.md).
12. **Shared transitions measure in JS, before the commit.** The arriving view flies in the
    overlay (decision 18). The source view isn't copied; it's hidden for the flight.
    - Hidden in the commit that starts the flight (`setTransitionStyle`, opacity 0), shown
      again when native reports the end: the animator keeps the views on shared flights and,
      at the end of a pull, reports each one that no longer animates (landed, deleted, or never
      started) through the SolidUI module's `onSharedEnd` event emitter. If the arriving view
      goes before it lands, the source shows at once: it's the one flying back.
    - *Alternative:* hide the source natively, rewriting its props in the mount pipeline for the
      flight; every JS commit to it would need the same rewrite.
    - It's simple, and it works for same-screen swaps, grid → detail and back.
    - A counterpart that stays mounted and flies back is lifted too (decision 27), and the view
      it flies from is hidden at once (`setTransitionStyle`, opacity 0). That view is still
      drawn when an ancestor exits, as a detail screen fading out does; without the lift, the
      fly-back would go under that screen and the tile's later siblings, with two copies showing.
13. **The window's size is used for slides**, from `Dimensions`, not the parent's size.
    - *Alternative:* the parent's frame, which needs a measure per transition.
14. **`measure` returns the final layout while a view animates.** Layout transitions only change
    the mounted views, not the shadow tree.
15. **Moving a node to another surface throws.** A move within a surface keeps the native view
    (the reparenting pass).
16. **Reordered children are appended one by one** (`packages/renderer/src/host.ts`, `build`).
    - Yoga takes a new child list of the same length as clean when each child's style matches the
      old child's at that index (`YogaLayoutableShadowNode::updateYogaChildren`), so reversed
      rows would keep their old frames. `appendChild` dirties the parent, as React's reconciler
      does.
    - This applies only when a parent's child count is unchanged.
    - `completeRoot` (the surface's top level) can't do this, so top-level reorders of identical
      views are still affected.
17. **Prop handlers registered late take over existing values.** Metro's inline requires load
    `@vipierozan99/solid-native-animated`'s transitions module at its first use, which can come after views
    that set `sharedTransitionTag` were made. `registerPropHandler` walks the trees and moves
    such props from native to the handler.
    - The module loads with the package, from `native.ts` (`import "./transitions"`), so a screen
      that sets the props but uses none of the module's exports still gets them handled. The
      import can't go in `index.ts`: Babel's lazy imports merge it with index's re-exports from
      the module into one lazy require.
    - *Alternative:* register eagerly, which needs every app to import the package for its side
      effects.
18. **Flights draw in a per-surface overlay, by rewriting mutations, not through the JS tree.**
    The live native view moves into the overlay and back. Neither Fabric's shadow tree nor JS
    sees it: the shadow tree keeps the view in its parent, and the mount layer is rewritten in
    the pipeline (`OverlayLifts`) with a placeholder holding the index.
    - Why: the view keeps its state, such as a ScrollView's offset. Layout keeps running in the
      real parent. JS needs no extra tree. Android's `ViewOverlay`, Flutter's Navigator overlay
      and the web's `::view-transition` escape clipping and z-order the same way.
    - The overlay is a real view in the JS tree. Native can't create it, since only JS commits
      grow the shadow tree. It's built last, so it draws above the dev overlay too.
    - It's on by default for moves and shared arrivals. Without it, a view flying out of a
      clipped parent or under later siblings is hidden.
    - *Alternative:* a native overlay outside React (a decor view or window), with Android-only
      code and no Fabric involvement. Mounting there would bypass Fabric's mount items.
    - *Alternative:* moving the node into an overlay in the JS tree. That changes layout (the
      parent loses the child for the whole flight) and needs coordinates computed in JS.
    - *Alternative:* bitmap snapshots (RN's experimental `ViewTransitionModule` takes them):
      they lose live content.
19. **The overlay is found by its nativeID, in the commit that makes it.** The transitions module
    loads lazily, so the first shared flight often comes in the same commit as the overlay. The
    pipeline sees the overlay's Create first, then queues the inserts into it after its own
    Create and Insert.
20. **Progress is a native drive per node, ids shared with the graph.** A `drive` op makes a
    watcher that sends values to native instead of JS. Native keeps the latest value per id.
    - Values from before an animation began don't count (`armedAt`). Otherwise the last
      gesture's 1 ends the next transition at once: JS's reset to 0 goes with the JS commit, and
      the graph may apply it after that commit mounts.
    - Progress is linear unless `.easing` is given; a spring has no meaning under a finger.
    - *Alternative:* drive by JS commits (set a frame each move): a commit per touch move.
21. **Presence is a prop on the parent, not a component.** `presenceMode` changes how the
    renderer treats the parent's ghosts and new children, which only the renderer knows.
    - Held children aren't built, so they're absent from the native tree and from layout. Solid
      still sees them, and they keep their place.
    - *Alternative:* a `<Presence>` component like Framer Motion's `AnimatePresence`. It would
      need to own its children's mounting, which Solid's reconciler does here.
22. **One mount pipeline, owned by the renderer.** Fabric runs `MountingOverrideDelegate`s in
    registration order, and the rewrites depend on their order (reparenting, then the animator,
    then the overlay). The pipeline is the only delegate; the order is written in
    `pullTransaction`; stages ask for lifts instead of rewriting the tree's shape.
    - The two rewrites stay separate passes: reparenting is stateless (one transaction), lifting
      keeps state across transactions. Merging them into one loop wouldn't make either simpler.
    - It doesn't take `UIManager::setAnimationDelegate`: there's one slot, and taking it
      disables RN's `LayoutAnimation`.
    - *Alternative:* several delegates and an ordering API. That keeps a model of the native tree
      per delegate.
23. **Transition config isn't sent as props** (read from `Props::rawProps`). `rawProps` holds only
    what the latest update set, so a re-inserted view would lose its config, and iOS doesn't keep
    raw props at all. Decision 26 is what's used.
24. **The mount rewrites are checked by randomized tests.** The C++ tests run the rewrites
    against random trees and moves, diffed like Fabric (each parent's Removes descending, then
    Inserts ascending), on a fake Android mount layer: a view with a parent can't be inserted, a
    Remove checks the tag at its index, Deletes run last. Two orderings they hold the rewrites to:
    - a moved view's Update goes after its Insert, not while it's still in its old parent;
    - Removes hoisted ahead of an Insert go before the first Insert into that parent, so their
      indices aren't stale.
25. **Views with transition props aren't a component type of our own** (a codegen'd View with
    typed transition props). A node's component type is fixed when it's made, so Views configured
    later, and Text or Image, would still need another channel; it would make
    `@vipierozan99/solid-native-animated` an Android library, and iOS would need a component view.
26. **Transition config is a native table keyed by the node's ShadowNodeFamily**
    (`LayoutAnimator::setTransition`, `setSharedStart`), written by synchronous calls from JS.
    - Why: Fabric has no channel for a library's per-view data. Props belong to a component
      type: iOS drops unknown ones, Android keeps the latest update's keys (decision 23), and a
      type of our own can't be chosen after the node is made (decision 25). The family is the
      identity Fabric keeps across clones, and the renderer keeps a node's ShadowNode while the
      node lives, so a re-inserted node's view is created with the same family and tag.
    - Order: the renderer runs `whenCreated` callbacks right after a node's `createNode`, before
      the commit completes, or at once for a node that exists. So the config is in the table
      before any pull of the commit it's for.
    - Any component, at any time, on both platforms, with no Android library and no raw props.
      A shared start is an entry taken once.
    - Lifetime: entries hold the family weakly and go when it does (`sweep`, amortized over
      writes). A view deleted natively keeps its config, for a re-insert.
    - Cost: the table isn't tied to a tree revision. On Android, pulls happen in the commit, so
      a config always applies to its commit. On iOS (pulls on the main thread, later), a config
      written for the next commit can apply to one still being mounted: that commit animates
      with the newer config. A shared start for a view already mounted can be taken by a frame
      pull just before its commit; the flight starts a frame early.
    - *Alternative:* a slot on `ShadowNodeFamily` in Fabric (a patch, or an upstream proposal).
      That's this table with Fabric holding it; we'd have to build React Native from source and
      every app would need the patch. If one lands upstream, only `setTransition` changes.
    - *Alternative:* every View a component type of our own: fixes late config for Views only,
      and needs a copy of `ViewShadowNode`'s flattening rules to keep view flattening.
    - *Alternative:* `enableAccumulatedUpdatesInRawPropsAndroid`: Android only, an app-wide flag.
27. **The pipeline keeps a copy of the native tree** (`OverlayLifts::observe`, every
    transaction, before the overlay exists too), built from the mutations it sends. Lifting a
    view that's already mounted needs its native parent and index: Fabric's mutations give them
    only on an Insert or Remove, and the shadow tree's parent can be a flattened view that isn't
    native. With the copy, `liftMounted` takes the view out of its parent, leaves a placeholder
    at its index and inserts it in the overlay, before the transaction's own mutations.
    - Cost: a vector of children per native parent and a parent per view, updated per
      mutation.
    - Checked by the C++ tests: a hand-written case, and mounted lifts at random in the
      randomized lifts (the same invariants: native matches Fabric, placeholders at the lifted
      views' indices).
    - *Alternative:* find the parent in the shadow tree and skip flattened ancestors by
      Fabric's rules. That repeats Fabric's flattening logic, and still needs the index among
      native siblings, placeholders included.
28. **Shared flights morph props through `cloneProps`, over the view's own raw props.** The
    frame loop's Update per frame carries props built with the component descriptor's
    `cloneProps` and a `RawProps` of the interpolated values. That sets the typed fields (Props
    2.0's diff) and the raw props (Props 1.5), so it reaches Android either way. Unless React
    Native accumulates raw props (`enableAccumulatedUpdatesInRawPropsAndroid`, off by default),
    a clone's raw props are only the ones given, and Android creates a view from them: a view
    created by a flight would come up without a background. So the animator merges the view's raw
    props first. For the same reason a landing sets every prop a flight may have set (opacity,
    background color, corner radii, transform) from the view's typed props, or to null: Android
    applies raw props as an update, and a JS update's raw props are only what changed, so the
    view's own props would leave the last frame's transform in place.
    - *Alternative:* animate in JS (the morph as a UI-graph style): JS can't reach a popped
      screen's views, which react-native-screens keeps drawing after Fabric deletes them.
29. **A crossfade keeps a deleted counterpart as copies.** Fabric deletes a popped screen's
    views, while react-native-screens keeps them drawn for the exit: `startViewTransition` keeps
    them attached to their parent, so inserting one into the overlay throws ("already has a
    parent"). The pipeline (`keep` and `release` requests) creates copies with new tags, Inserts
    them into the overlay at the view's page position, and routes later Updates of the view to
    its copy. The view itself is hidden in the transaction that keeps it, and goes with its
    screen.
    - *Alternative:* a custom overlay view that calls `endViewTransition` and takes the view.
      Reaches into react-native-screens' views.
    - *Alternative:* no crossfade for a popped counterpart: the pop would morph and the push
      crossfade.
    - The fade: the view fades in over its counterpart, which stays opaque until the last
      fifth (kept copies go under what the same transaction lifts, so the view is on top on
      push and pop alike). A symmetric crossfade (one out as the other comes in) shows through
      halfway: two identical views at half opacity cover about 75%. The web avoids that with
      `plus-lighter` blending, which Android Views don't have across siblings.
30. **A flight between screens follows the screen's transition progress.** The animator listens
    to events natively (`UIManager::addEventListener`, returning false so JS gets them too) and
    keeps each screen's `topTransitionProgress` as progress `kScreenProgress + tag`.
    react-native-screens emits it every animation frame on Android (`ScreensAnimation`). A shared
    flight that starts in a transaction creating or deleting an `RNSScreen` uses the
    progress-driven path with the progress of the screen its view is in: on push and on pop,
    the screen coming in. Its own easing is dropped, as the screen's progress is eased already.
    It holds until the first event (about 45 ms after the commit on the emulator), and runs on
    its own clock if none comes within 300 ms.
    - *Alternative:* the style's own timing: lands before or after the screen does.
    - *Alternative:* listen in JS: a frame late at best, and JS may be busy mounting the screen.
31. **Shared tags match within a scope** (`SharedTransitionScopeContext`, in core because
    navigation doesn't depend on animated). A scope is a group and a key; two views match only
    in the same group, and only if the group pairs their keys. Views outside any scope match
    across the app. The stack gives each screen its key in one group per stack; the
    group pairs a key with itself and the two screens of the latest push or pop, from the top
    before and after each change of the entries. `SharedTransitionBoundary` is a group that
    pairs everything. Between two keys, a flight crossfades unless its style sets `crossfade`:
    the screens' views usually differ, and a morph shows only one of them.
    - *Alternative:* match by tag across the app (Reanimated without a boundary): a screen
      further down the stack with the same tag could be the counterpart.

## Workarounds for React Native

Moves and the overlay rewrite Fabric's mutations after its diff, which rests on ordering details
Fabric doesn't promise. Reanimated works at the same layer, so this is RN's standard position,
and the most fragile part; the randomized tests (decision 24) guard it. Each other gap in React
Native has a workaround here, and a small upstream fix would remove it:

| Problem | Upstream fix | Workaround it removes |
|---|---|---|
| The registry drops nulls (`AnimatedPropsRegistry.cpp`, `merge_patch`) | keep an explicit null in the pending merge (~10 lines) | `RESET_VALUES` (decision 11) |
| A family's parent is set once (`ShadowNodeFamily::setParent`) | allow it to change on a move (1–5 lines) | "a moved view can't reflow" |
| Yoga takes a reordered list as clean | compare children by identity (~10 lines) | appending one by one (decision 16) |
| Fabric can't reparent | the differ emits Remove + Insert across parents (a few hundred lines, plus Android's mount layer) | `keepMovedViews` |
| No overlay | "mount this view under another parent" in the mounting coordinator and both platforms (large) | little |

React Native isn't patched here: the app uses RN's prebuilt Android library, so any C++ change
needs React Native built from source, a heavy build, and a rebase every RN release, and
`patch-package` can't touch the prebuilt library. Worth revisiting if React Native gets built
from source anyway.

## Limitations

- **iOS**: not built or checked. Everything here is Android only so far. The config table needs
  nothing per platform; on iOS a config can apply one commit early (decision 26). Across
  navigation, flagged so the design doesn't rule it out:
  - Swipe-back: UIKit calls `viewWillDisappear` when the swipe begins (`onWillDisappear`), and
    react-native-screens sends `onGestureCancel` and `onTransitionProgress`. Views can lift at
    the start, native scrubs by progress (decision 30), and a cancel lands them back.
  - Modals are presented above the root view, so the surface's overlay draws under them: it
    needs an overlay per presentation, which the lift already takes as a parameter.
  - Progress events are dispatched from the main thread too, so decision 30's listener works
    the same way.
- **Reflow**: views only (the `ViewKind` trait; the props are static_cast, since RTTI doesn't
  match across libraries).
  - A view whose `flex` decides its size can't be pinned; flex wins.
  - Reflow relies on `ShadowNodeFamily`'s parent link, which is set once, when the view is first
    appended. A view moved to another parent can't be pinned (no animation).
- **Overlay**:
  - Only these are lifted: a move to another parent, a shared arrival, a shared counterpart
    flying back, and a crossfade's counterpart (kept as copies when Fabric deletes it). Frame
    changes within a parent aren't.
  - A hidden source shows again a commit after the landing (the event goes through JS).
  - A lifted view takes no touches while it flies: the overlay is `pointerEvents: "none"`.
  - A lifted view doesn't inherit its parents' opacity or transforms while it flies.
- **Exits**:
  - Re-inserting a view while its ghost exits makes a new view. The ghost finishes; the exit
    isn't reversed.
  - Whether a ghost pinned `position: absolute` from Yoga's frame holds up under transformed and
    scrolling parents isn't checked.
- **Presence**:
  - Exits are only for views with a committed layout (decision 10), so `wait` doesn't wait for
    a view that was never laid out.
  - Held children get their `layout` config sent before they're built, which is harmless.
  - A shared transition on a held child measures its counterpart at the hold, not at the
    release.
- **Progress**:
  - A progress-driven transition keeps the frame loop running until its value reaches 1, even
    when the value doesn't move. A transition that reverts ends at once.
  - There's no predictive-back integration: the progress value has to come from a gesture the
    app handles.
- **Across navigation**:
  - Android's predictive back can't scrub a flight: react-native-screens 4.31's stack has no
    in-app predictive back, so Back is an animated pop (which flights follow). It needs
    react-native-screens to support it, or a stack animation of our own.
  - A pop that native starts itself reaches JS only after its animation (`onDismissed`), so
    the flight would start late, from a screen already gone. The stack turns that off for
    Android's toolbar arrow (`nativeBackButtonDismissalEnabled={false}`: it asks JS, as system
    Back does); iOS's swipe-back and modal swipe-down are native (see iOS).
  - A flight lands at its view's final position: it doesn't follow its screen while the screen
    slides, it arrives as the slide ends.

## Checking on device

```sh
# release build: cd apps/example/android && ./gradlew installRelease
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list        # or accordion, shared, interactive, presence, config, keyframes
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list:manual # no timer
adb shell am start -n com.solidexample/.MainActivity --es screen layout --es scenario moves           # reparenting + layout
adb shell am start -n com.solidexample/.MainActivity --es screen stack --es scenario shared           # across navigation; or modal
node apps/example/scripts/layout-bench.mjs                                                            # frames vs Reanimated
pnpm test:cpp                                                                                         # the mount rewrites (--device: on the emulator)
```

Each timed scenario logs the animator's counters (`stats={...}`) when it ends. Every scenario
runs on the Android emulator with no errors or soft exceptions. What each one checks:

| scenario | checks |
|---|---|
| `moves` | views moved across parents are lifted and land; a moved ScrollView keeps its offset |
| `shared` | arrivals and fly-backs each lift; a close shows one tile flying over the fading detail screen into its slot |
| `list` | entering, exiting and keyed reorders |
| `accordion` | every layout mode, reflow included |
| `presence` | the three `presenceMode`s; `wait` fades the old card out, then the new one in |
| `interactive` | `.progress` under a drag: a long drag opens, a short one reverts, a long one closes |
| `config` | config survives what native does to a view: a config in a commit of its own, a remove and re-insert, `layout` set after the view is built, a Text |
| `stack shared` | push and pop crossfade with the screen's slide; the overlay is empty afterwards, also with long flights interrupted mid-way |
| `stack modal` | the avatar flies into the compose modal and back, drawn over the sliding sheet |
| `keyframes` | keyframe entering and exiting: rotation, scale and color mid-entry |

The stack's push and pop are also end-to-end tests (`pnpm test:e2e`, docs/testing.md): crossfade
order, z-order in the overlay, props restored on landing.

## Cost

`node apps/example/scripts/layout-bench.mjs` uses the `layout` screen's `boxes:<n>` scenario: n
boxes whose width toggles every second, so every box moves. Each toggle starts an 800 ms
transition for every box:
- **solid**: `layout={LinearTransition.duration(800)}`.
- **react**: Reanimated 4.8.1's `LinearTransition`, same easing.

Setup: Android emulator, release builds, RN 0.88.1, 8 s windows. Times are in ms, as p50/p90.
`dropped` includes the 200 ms idle gap in every second.

| app | n | fps | dropped | frame | anim | ui | CPU ui | CPU process |
|---|---|---|---|---|---|---|---|---|
| solid | 50 | 47 | 21.7% | 16.9/17 | 0.7/0.9 | 1.9/2.4 | 8.3% | 16.6% |
| react | 50 | 42.2 | 29.8% | 16.9/17 | 4.6/5.3 | 5.6/6.7 | 24.4% | 32.2% |
| solid | 200 | 47 | 21.7% | 16.9/17 | 1.3/1.6 | 3.3/4.7 | 14.7% | 27.6% |
| react | 200 | 42.5 | 29.4% | 16.8/17 | 5.8/6.7 | 6.8/7.8 | 32% | 42.4% |
| solid | 800 | 47.1 | 21.7% | 16.9/17 | 2.5/3.2 | 5.6/7.4 | 26.6% | 41% |
| react | 800 | 37.8 | 37.1% | 33.5/50.2 | 14.1/15.1 | 28/35.8 | 76.4% | 97.9% |

- **The mount path is cheap.** At 800 boxes the animator's whole frame (pull and mount) is about
  2 ms on the main thread, about 2.4 µs per view. Reanimated's cost is in stepping each view's
  animation in a worklet.
- **800 boxes:** solid stays on 16.9 ms frames. Reanimated drops to every second or third vsync.
- **Without transitions,** both apps idle at about 2–9% CPU.
- **Not measured:** reflow mode, which costs a commit and a layout per frame by design; iOS.
