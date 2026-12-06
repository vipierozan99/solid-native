# Transitions

Four props animate the structure of the UI. They come from `@solid-native/animated`:
- `layout` animates a view's frame changes.
- `entering` animates a view in when Solid inserts it.
- `exiting` animates a view out when Solid removes it.
- `sharedTransitionTag` flies a view from where another view with the same tag was.

The API follows Reanimated's builders, so code ports across. The design is in
docs/layout-animations-research.md (sections A–F) and the spikes behind it are in
docs/layout-spike.md. This page covers what shipped, how it works, and every decision made
along the way, with the alternatives, so a different path can be picked later.

```tsx
import { FadeInLeft, FadeOutRight, LinearTransition } from "@solid-native/animated";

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
  2. each stage runs: the animator (`LayoutAnimator`, from `@solid-native/animated`);
  3. views fly in, and land from, the surface's overlay (`OverlayLifts`, `MountRewrites.h`).

  The rewrites are templates over a small traits type, with no React Native types, tested
  against a fake Android mount layer (`packages/renderer/cpp/test`, `npm run test:cpp`).
- **`layout`**: `packages/animated/cpp/LayoutAnimator.cpp`, a stage of the pipeline.
  - The config is set from JS before the commit it's for (`setTransition`, a synchronous call
    on the SolidUI module) and kept by the node's ShadowNodeFamily while the node lives
    (decision 26). In each pull, an Update
    that changes a configured view's frame is mounted at the frame on screen, and an animation
    starts towards the new one. So is a Remove + Insert of the same tag.
  - Each frame, the AnimationBackend's frame callback asks the animating surfaces for a
    mount-only pull (`notifyDelegatesOfUpdates`: no commit, no layout, no diff). The pull then
    appends an Update for each view's next frame.
  - Animations are stepped in C++: closed-form springs, timing, and the described easings.
- **Reflow** (experimental): the animator is also a `UIManagerCommitHook`.
  - On each React commit it lays out a copy of the tree to learn the view's natural size, then
    pins the view's Yoga size (width or height, with min and max) to the animation's current
    value.
  - Each frame commits the next pinned size from the UI thread. The last commit puts back the
    view's own size, taken from its React props.
  - Configured views that a reflow frame moves follow it: their animations shift by the same
    amount instead of retargeting every frame.
- **`entering` and `exiting`**: in the renderer (`packages/renderer/src/host.ts`).
  - The entering handler runs synchronously, at the view's first insertion and under its owner.
    The style it sets goes into the first commit, so nothing shows before it.
  - An exiting view stays in the tree as a ghost, pinned `position: absolute` at its last frame,
    until its handler calls `done()`.
  - The presets drive one progress UI value (0 → 1), with a `createUIMemo` per style key
    (packages/animated/src/transitions.ts).
- **Shared transitions**: in JS, before commits.
  - A view with a tag that isn't committed yet measures its counterpart's committed rect
    (`HostNode.measureCommitted`), or takes the rect of one removed in the same flush. It gives
    native that rect, in page coordinates, with the config (`setSharedStart`), right after the
    view's `createNode`. Native takes each start once.
  - On its Insert, the animator converts the rect to the new parent's coordinates and animates
    from there. A view already mounted (a counterpart flying back) starts in the same pull.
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

1. **Layout transitions are stepped in C++, not in worklets.** The spike measured Reanimated's
   per-view worklet stepping as most of its cost (docs/layout-spike.md, "Cost").
   - Cost of this choice: easings must be described (decision 2), and custom curves aren't
     supported.
   - *Alternative:* step every view from one worklet call per frame. That would allow any
     easing, for one JS-runtime call per frame.
2. **Custom easings are refused for `layout`**, with an error that says why.
   - *Alternative:* sample the easing on JS into a lookup table sent with the config: 64 samples,
     linear interpolation.
3. **The config reaches native before the view's first commit** (decisions 23 and 26). It used to be sent
   by tag after that commit, so that the animator's delegate registered after the reparenting
   pass; the mount pipeline (decision 22) made the order explicit instead.
4. **Retargeting.** A timing restarts from where the view is, at speed 0, for the full duration.
   A spring keeps its velocity. The delay applies only to a fresh start.
   - *Alternative:* scale the remaining timing duration by distance (iOS-like).
5. **Frame mode is the default.** Children snap to their final layout and the view's frame
   animates. This is Reanimated's `LinearTransition`.
   - `position()` and `reflow()` are opt-in, from research section D.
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
10. **Exits are ghosts in the renderer** (research section A), pinned `position: absolute`.
    Siblings reflow at once (Motion's `popLayout`).
    - *Alternative:* keep the ghost in the flow until it ends, so siblings move when it's gone
      (`wait`). That would make a `<Presence mode>` option.
11. **A UI-owned style key that is removed is set to an explicit default, not null**
    (`RESET_VALUES` in `packages/animated/src/graph.ts`). This applies, for instance, when an
    entering view's own style takes over at `done()`.
    - The AnimationBackend's registry keeps UI updates in a pending map that only a JS commit
      drains. A null merged into an existing pending entry deletes the key there instead of
      carrying the null on. The main map keeps the old value, and the next JS commit restores it.
      Rows went invisible: their first frame had opacity 0.
    - Keys without a default still send null and can hit the same bug.
    - *Alternative:* fix `AnimatedPropsRegistry::update` upstream so a null survives the pending
      merge. That would be the real fix.
12. **Shared transitions measure in JS, before the commit.** The arriving view flies in the
    overlay (decision 18). The source view isn't copied; it's hidden for the flight.
    - Hidden in the commit that starts the flight (`setTransitionStyle`, opacity 0), shown
      again when native reports the end: the animator keeps the views on shared flights and,
      at the end of a pull, reports each one that no longer animates (landed, deleted, or never
      started) through the SolidUI module's `onSharedEnd` event emitter. If the arriving view
      goes before it lands, the source shows at once: it's the one flying back.
    - On the emulator, each open's end came about 0.95 s after it started (the demo's spring).
      *Alternative:* hide the source natively, rewriting its props in the mount pipeline for the
      flight; every JS commit to it would need the same rewrite.
    - It's simple, and it works for same-screen swaps, grid → detail and back.
    - A counterpart that stays mounted and flies back is lifted too (decision 27), and the view
      it flies from is hidden at once (`setTransitionStyle`, opacity 0). That view is still
      drawn when an ancestor exits, as a detail screen fading out does; before, the fly-back
      went under that screen and under the tile's later siblings, while the departing tile
      faded with its screen: two copies, one half hidden, which flickered.
13. **The window's size is used for slides**, from `Dimensions`, not the parent's size.
    - *Alternative:* the parent's frame, which needs a measure per transition.
14. **`measure` returns the final layout while a view animates.** Layout transitions only change
    the mounted views, not the shadow tree.
15. **Moving a node to another surface throws.** A move within a surface keeps the native view
    (the reparenting pass).
16. **Reordered children are appended one by one** (`packages/renderer/src/host.ts`, `build`).
    - Yoga takes a new child list of the same length as clean when each child's style matches the
      old child's at that index (`YogaLayoutableShadowNode::updateYogaChildren`). Reversed rows
      kept their old frames. `appendChild` dirties the parent, as React's reconciler does.
    - This applies only when a parent's child count is unchanged.
    - `completeRoot` (the surface's top level) can't do this, so top-level reorders of identical
      views are still affected.
17. **Prop handlers registered late take over existing values.** Metro's inline requires load
    `@solid-native/animated`'s transitions module at its first use, which can come after views
    that set `sharedTransitionTag` were made. `registerPropHandler` walks the trees and moves
    such props from native to the handler.
    - The module loads with the package, from `native.ts` (`import "./transitions"`). Without
      that, a screen that set the props but used none of the module's exports never loaded it,
      and its props did nothing. The import can't go in `index.ts`: Babel's lazy imports merge
      it with index's re-exports from the module into one lazy require.

18. **Flights draw in a per-surface overlay, by rewriting mutations, not through the JS tree.**
    The live native view moves into the overlay and back. Neither Fabric's shadow tree nor JS
    sees it: the shadow tree keeps the view in its parent, and the mount layer is rewritten in
    the pipeline (`OverlayLifts`) with a placeholder holding the index.
    - Why: the view keeps its state, such as a ScrollView's offset (checked with the `moves`
      scenario). Layout keeps running in the real parent. JS needs no extra tree.
    - The overlay is a real view in the JS tree. Native can't create it, since only JS commits
      grow the shadow tree. It's built last, so it draws above the dev overlay too.
    - It's on by default for moves and shared arrivals. Without it, a view flying out of a
      clipped parent or under later siblings is hidden.
    - *Alternative:* a native overlay outside React (a decor view or window), with Android-only
      code and no Fabric involvement. Mounting there would bypass Fabric's mount items.
    - *Alternative:* moving the node into an overlay in the JS tree. That changes layout (the
      parent loses the child for the whole flight) and needs coordinates computed in JS.
19. **The overlay is found by its nativeID, in the commit that makes it.** The transitions module
    loads lazily, so the first shared flight often comes in the same commit as the overlay. The
    pipeline sees the overlay's Create first, then queues the inserts into it after its own
    Create and Insert. (It used to be registered by tag before that commit: a separate channel,
    whose order against the commit had to be arranged.)
20. **Progress is a native drive per node, ids shared with the graph.** A `drive` op makes a
    watcher that sends values to native instead of JS. Native keeps the latest value per id.
    - Values from before an animation began don't count (`armedAt`). Otherwise the last
      gesture's 1 ends the next transition at once: JS's reset to 0 goes with the JS commit, and
      the graph may apply it after that commit mounts. On device, the auto scenario raced either
      way.
    - Progress is linear unless `.easing` is given; a spring has no meaning under a finger.
    - *Alternative:* drive by JS commits (set a frame each move): a commit per touch move.
21. **Presence is a prop on the parent, not a component.** `presenceMode` changes how the
    renderer treats the parent's ghosts and new children, which only the renderer knows.
    - Held children aren't built, so they're absent from the native tree and from layout. Solid
      still sees them, and they keep their place.
    - *Alternative:* a `<Presence>` component like Framer Motion's `AnimatePresence`. It would
      need to own its children's mounting, which Solid's reconciler does here.

22. **One mount pipeline, owned by the renderer** (docs/transitions-review.md). Fabric runs
    `MountingOverrideDelegate`s in registration order, and two of them (reparenting, then the
    animator with its overlay pass) depended on that order and each kept its own idea of where
    native views were. The pipeline is the only delegate; the order is written in
    `pullTransaction`; stages ask for lifts instead of rewriting the tree's shape.
    - The two rewrites stay separate passes: reparenting is stateless (one transaction), lifting
      keeps state across transactions. Merging them into one loop wouldn't make either simpler.
    - *Alternative:* keep two delegates and an ordering API. That keeps two models of the native
      tree.
23. **Superseded by decision 26.** **Transition config travels in the commit, as props** (`solidLayoutTransition`,
    `solidSharedFrom`), read from `Props::rawProps`, which Android keeps in C++.
    - Why: the config belongs to the commit that sets it. As TurboModule calls by tag, it had to
      be ordered against commits by hand (`afterCommit`, the overlay's early registration, the
      owner cleanup that cleared it).
    - Android pulls a transaction at every commit, and `rawProps` holds what that commit's update
      set, so every change is seen (or all props, with `enableAccumulatedUpdatesInRawPropsAndroid`).
    - iOS doesn't keep raw props. Decision 26 replaced this.
    - Progress stays a separate channel (`armedAt`, decision 20): it comes from the UI thread.
    - *Alternative:* keep the TurboModule calls and queue them to apply with the next commit's
      transaction number. That's a second channel with an ordering protocol.
24. **The reparenting rewrite was fixed by randomized tests.** The C++ tests run the rewrites
    against random trees and moves, diffed like Fabric (each parent's Removes descending, then
    Inserts ascending), on a fake Android mount layer: a view with a parent can't be inserted, a
    Remove checks the tag at its index, Deletes run last. They found two bugs the demos didn't:
    - a moved view's Update came before its Insert, while it was still in its old parent;
    - Removes hoisted ahead of an Insert used stale indices when the parent had already gained a
      child. They now go before the first Insert into that parent.
25. **Superseded by decision 26.** A View with a transition prop was a SolidView (a codegen'd
    View whose transition props were typed), built as one if it had the prop before its first
    commit. It fixed a re-inserted view losing its config (the `config` scenario showed the loss
    with raw props), but the component type is fixed when the node is made: Views configured
    later, and Text or Image, still needed raw props. It also made `@solid-native/animated` an
    Android library (a view manager for the name), and iOS would have needed a component view.
    - Checked while doing it: the limit "the AnimationBackend's commit hook drops raw props" was
      read from the code, not seen. On 0.88.1 a React commit on a view with a UI-animated opacity
      kept the config in raw props (`opacity,solidLayoutTransition`).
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
    - Any component, at any time, on both platforms. It removed SolidView, the Android library,
      raw props reading, and the shared starts' numbering (a start is an entry taken once).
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
    - *Alternative:* every View a SolidView: fixes late config for Views only, and needs a copy
      of `ViewShadowNode`'s flattening rules to keep view flattening.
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

## Limitations

- **iOS**: not built or checked. Everything here is Android only so far. The config table needs
  nothing per platform; on iOS a config can apply one commit early (decision 26).
- **Reflow**: views only (the `ViewKind` trait; the props are static_cast, since RTTI doesn't
  match across libraries).
  - A view whose `flex` decides its size can't be pinned; flex wins.
  - Reflow relies on `ShadowNodeFamily`'s parent link, which is set once, when the view is first
    appended. A view moved to another parent can't be pinned (no animation).
- **Overlay**:
  - Lifted: a move to another parent, a shared arrival, and a shared counterpart flying back.
  - A hidden source shows again a commit after the landing (the event goes through JS).
  - Frame changes within a parent aren't lifted either.
  - A lifted view takes no touches while it flies: the overlay is `pointerEvents: "none"`.
  - A lifted view doesn't inherit its parents' opacity or transforms while it flies.
- **Re-inserting a view while its ghost exits** makes a new view. The ghost finishes; the exit
  isn't reversed.
- **Presence**:
  - Exits are only for views with a committed layout (decision 10), so `wait` doesn't wait for
    a view that was never laid out.
  - Held children get their `layout` config sent before they're built, which is harmless.
  - A shared transition on a held child measures its counterpart at the hold, not at the
    release.
- **Progress**:
  - A progress-driven transition keeps the frame loop running until its value reaches 1, even
    when the value doesn't move. A transition that reverts ends at once.
  - There's no predictive-back integration yet: the progress value has to come from a gesture
    the app handles.

## Checking on device

```sh
# release build: cd apps/example/android && ./gradlew installRelease
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list        # or accordion, shared, interactive, presence, config, keyframes
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list:manual # no timer
adb shell am start -n com.solidexample/.MainActivity --es screen layout --es scenario moves           # reparenting + layout
node apps/example/scripts/layout-bench.mjs                                                            # frames vs Reanimated
npm run test:cpp                                                                                      # the mount rewrites, on the emulator
```

Each timed scenario logs the animator's counters (`stats={...}`) when it ends. On the Android
emulator, the overlay, progress and presence work was checked as follows, with no soft
exceptions in any run:

| scenario | result |
|---|---|
| `moves` | 4 moves, 4 lifts, 4 landings; screenshots mid-flight; the ScrollView keeps its offset |
| `shared` | 3 lifts for 3 arrivals, the first included; the 3 fly-backs aren't lifted |
| `interactive` (auto run) | the card's height sampled through a step: 100 → 108 → 124 → 149 → … → 320 dp |
| `interactive` (`adb input swipe`) | a long drag opens; a short one reverts; a long one closes |
| `presence` | per-pixel samples show `wait` fading the old card out, then the new one in |

After the mount pipeline and config props (decisions 22–24), the same runs gave the same
counters: `moves` 4 moves and 4 lifts (192 views kept across parents, 7 Removes hoisted);
`shared` 3 lifts for 6 starts; `list` 37 animations, 9 moves; `accordion` 4 reflows;
`presence` 8; `interactive` 100 → 103 → 116 → 137 → … → 320 dp. No soft exceptions, and Android
ignores the two unknown props.

With the config table (decision 26): `shared` 3 lifts for 6 starts, `presence` 8, `moves` 4
moves and 4 lifts (192 kept, 7 hoisted), `interactive` 8, and the same per-step counts as the
commit before it for `list` (33 started, 9 moves) and `accordion` (22, 4 reflows). (`list` and
`accordion` were 37 and 27 on earlier versions of the demo screen; the previous commit gives 33
and 22 on this one.) And:

| scenario | result |
|---|---|
| `config` | `started+` per step: 0, 0, 1, 1, 1, 1, 1, 0, 1, 1. A (UI-animated opacity) animates after getting its config in a commit of its own; B after a remove and re-insert (with raw props, under decision 23, it didn't: its Create's raw props held only `width`); C after getting `layout` once built; D, a Text, when B leaves and comes back and when its text grows |
| `keyframes` | 6 keyframe animations (4 in, 2 out) end with `finished=true` at 700 and 500 ms; screenshots mid-entry show the rotation, scale and purple → green |

With fly-backs lifted (decision 27): `shared` 6 lifts for 6 starts (3 before), `moves` 4 moves
and 4 lifts (7 hoisted), every scenario without errors or soft exceptions. A recording of
`shared` (screenrecord, frames compared one by one): each close shows one tile flying over the
fading detail screen into its slot. Before, the tile flew under the screen and its siblings, the
detail's tile faded with the screen, and one frame dropped it while the screen still showed.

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

**What the table shows:**
- **Same as the spike.** These are within noise of the spike's figures (docs/layout-spike.md,
  "Cost"). Making it a product (configs by tag, retargeting, moves, shared starts) added nothing
  measurable.
- **800 boxes:** solid stays on 16.9 ms frames. Reanimated drops to every second or third vsync.
- **Without transitions,** both apps idle at about 2–9% CPU.

**Not measured:**
- reflow mode, which costs a commit and a layout per frame by design;
- iOS.
