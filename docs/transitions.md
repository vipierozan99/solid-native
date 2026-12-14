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
Transitions) has a list, an accordion with every layout mode, shared tiles, a drag-driven card
(`.progress`) and the three `presenceMode`s.

**What runs where.**
- `layout` and shared flights run in C++, in the renderer's mount pipeline: after a commit, the
  animator rewrites Fabric's mutations so the view starts where it was on screen, then steps it
  every frame with no JS and no worklet.
- `entering` and `exiting` run on the UI graph: UI values laid over the view's style.
- An exiting view is a ghost: Solid has removed it, the renderer keeps it mounted until its
  animation ends.
- A view that changes parent, or arrives in a shared transition, flies in an overlay above the
  whole surface and lands back in its parent.
- The shadow tree (and `measure`) holds the final layout; only the mounted views animate.
  Reflow mode is the exception: it lays the tree out at a pinned size each frame.

## API

### `layout`

`layout={LinearTransition}`: when a commit changes the view's frame (a new size or position, a
keyed `<For>` reorder, a move to another parent), the view animates there from where it is on
screen.

| builder | does |
|---|---|
| `LinearTransition` | 300 ms, ease in-out quad (`withTiming`'s default) |
| `.duration(ms)`, `.easing(Easing.out(Easing.cubic))`, `.delay(ms)` | timing; the delay applies to a fresh start, not a retarget |
| `.springify(config?)`, `.damping()`, `.stiffness()`, `.mass()` | a spring, with `withSpring`'s parameters |
| `.position()` | the origin animates, the size snaps |
| `.reflow()` | the size animates through layout (experimental) |
| `.overlay(on = true)` | a view changing parent flies above everything (default on) |
| `.progress(value)` | follows a UI value (0 → 1) instead of a clock |

Pick a mode by what the content can take:
- **frame** (default): origin and size animate, children keep their final layout. A growing card
  shows its final content at once, clipped or stretched. No layout per frame.
- **position**: for content that mustn't stretch, such as text or images.
- **reflow** (experimental): each frame lays the tree out again at a pinned size, so content
  rewraps and siblings follow (accordions). A commit and a layout per frame per surface: keep it
  to a few views.

**Overlay.** A view that moves to another parent, or arrives in a shared transition, is lifted
into a view the renderer keeps over the whole surface, so it draws outside its parents' clipping.
A placeholder holds its index, and it lands there when the animation ends. `.overlay(false)`
keeps it in its parent.

**Progress.** `.progress(value)` puts the view at that fraction between where it was and where
it goes (through `.easing` if given), and ends at 1. Typically a gesture flips the state when it
starts and drives the value. Values set before the transition began don't count, so reset the
value to 0 when the gesture starts:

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

To cancel, as above: run the value back to 0, then flip the state back. At 0 the view is already
where it started, so the reverse transition ends at once.

### `entering` and `exiting`

| presets | |
|---|---|
| `FadeIn`, `FadeInUp`, `FadeInDown`, `FadeInLeft`, `FadeInRight` (and `FadeOut...`) | opacity 0 ↔ the view's own, plus a 25 dp offset |
| `SlideInLeft`, `SlideInRight`, `SlideInUp`, `SlideInDown` (and `SlideOut...`) | from or to off the window |
| `ZoomIn`, `ZoomOut` | scale 0 ↔ 1 |

They take `.duration`, `.easing` (any worklet easing), `.delay`, `.springify` and its
parameters, `.withCallback((finished) => ...)` (runs on JS) and `.progress(value)`.

**Presence.** A parent's `presenceMode` decides how exiting and entering children share it:

| `presenceMode` | an exiting child | a new child |
|---|---|---|
| `popLayout` (default) | leaves the layout at once (pinned `position: absolute`); siblings move up | enters at once |
| `sync` | stays in the layout until its exit ends | enters at once, beside it |
| `wait` | stays in the layout until its exit ends | mounts once every exit in the parent has ended |

```tsx
<View presenceMode="wait">
  <Show when={step()} keyed>
    {(s) => <View entering={FadeIn} exiting={FadeOut}>...</View>}
  </Show>
</View>
```

**Keyframes**, as Reanimated's: style values at percentages of the duration (or `from`/`to`),
each with the easing of the segment that ends there.

```tsx
const pop = new Keyframe({
  0: { opacity: 0, transform: [{ rotate: "-180deg" }, { scale: 0.2 }] },
  60: { opacity: 1, transform: [{ rotate: "20deg" }, { scale: 1.15 }], easing: Easing.out(Easing.cubic) },
  100: { transform: [{ rotate: "0deg" }, { scale: 1 }] },
}).duration(700); // default 500
<View entering={pop} />;
```

Values are numbers, angles or colors, one kind per key. A key holds its last value after its
last keyframe; one missing at 0 starts from the view's own value (Reanimated throws there).
Transforms apply in the order they first appear. Time is linear; only the keyframes' easings
shape it. Keyframes take `.delay`, `.withCallback` and `.progress` too.

**Custom.** `createTransition(({ window, style, frame }) => ({ opacity: [0, 1], translateY: [40, 0] }))`
animates `opacity`, `translateX`, `translateY`, `scale`, `scaleX` and `scaleY` between two values.
Entering ranges should end at the view's own values (`style`); exiting ones start from them.
Below that, the props take any function of the renderer's context (`EnterContext`,
`ExitContext`, in the API reference): `setStyle` lays a style over the view's own (UI values work, its `transform` goes
first), and `done()` ends the transition.

### Shared transitions

```tsx
<View sharedTransitionTag={`photo-${id}`} />            // in the grid
<View sharedTransitionTag={`photo-${id}`}               // in the detail view
      sharedTransitionStyle={LinearTransition.springify({ damping: 16 })} />
```

A view mounted while another with the same tag is on screen (or was removed in the same commit,
as in a swap) flies from that view's rect. The other view is hidden until the flight lands: only
the flying view shows. When the newer view goes while the older one is still mounted, the older
one flies back. The default style, `SharedTransition`, is 350 ms ease in-out.

The flying view morphs its opacity, background color and corner radii from its counterpart's to
its own. With `.crossfade()` both views fly, each scaled to the flight's rect, and the new one
fades in over the old (Material's container transform).

In a navigation stack (`@vipierozan99/solid-native-navigation`):
- A tag matches within one screen, and between the two screens of the latest push or pop.
  Pushing a third screen flies from the second, not the first.
- A flight between screens follows the screen's transition progress, and crossfades unless its
  style sets `crossfade` either way.
- The overlay draws above the stack's modals too.

`<SharedTransitionBoundary>` (from core or animated) makes tags below it match only each other.

### Easings

`layout` and shared flights step in C++, so their easing must be described, not called:
`Easing.linear`, `quad`, `cubic`, `sin`, `circle`, `exp`, `ease`, `bezier(...)`, `out(...)` and
`inOut(...)` carry a description. A custom worklet easing throws when passed to a
`LayoutTransition` builder. Entering and exiting take any worklet easing.

## Gotchas

- `layout` gives the view `collapsable: false` (Fabric would otherwise mount its children into
  an ancestor, and they wouldn't move with it). A child without `layout` jumps to its final place
  inside its moving parent; configured children animate their own frames.
- `measure` returns the final layout while a view animates.
- A lifted (flying) view takes no touches and doesn't inherit its parents' opacity or
  transforms until it lands. A hidden shared source shows again a commit after the landing.
- An exit can't be reversed: re-inserting a view while its ghost exits makes a new view, and an
  exit driven by `.progress` can't be undone.
- Exits need a committed layout: a view that was never laid out leaves at once, and `wait`
  doesn't wait for it.
- Moving a node to another surface throws.
- A view whose `flex` decides its size can't reflow; flex wins.

## How it works

- **The mount pipeline** (`packages/renderer/cpp/MountPipeline.h`), the renderer's only
  `MountingOverrideDelegate`. Per transaction, in order: moves across parents keep their native
  views (`keepMovedViews`, `MountRewrites.h`); each stage runs (the animator, `LayoutAnimator`,
  from animated); views fly in and land from the overlay (`OverlayLifts`). The rewrites are
  templates with no React Native types, tested on a fake Android mount layer
  (`packages/renderer/cpp/test`, `pnpm test:cpp`).
- **`layout`** (`packages/animated/cpp/LayoutAnimator.cpp`). The config is in a native table
  before the commit it's for (decision 26). In each pull, an Update that changes a configured
  view's frame, or a Remove + Insert of the same tag, is mounted at the frame on screen, and an
  animation starts towards the new one. Frames are relative to the native parent, which can
  differ from the JS parent. Each frame the AnimationBackend's callback asks the animating
  surfaces for a mount-only pull (no commit, layout or diff), which appends an Update per view;
  springs, timings and easings are stepped in closed form.
- **Reflow**: the animator is also a `UIManagerCommitHook`. On each React commit it lays out a
  copy of the tree to learn the view's natural size and pins the Yoga size to the animation's
  value; each frame commits the next pinned size from the UI thread, and the last puts back the
  view's own size. Pinned clones never become JS's shadow node references
  (`runtimeShadowNodeReference = false`), or the pin would carry into every later React commit.
  Changes under a pixel (rounding) don't start a reflow.
- **`entering` and `exiting`** (`packages/renderer/src/host.ts`). Entering runs synchronously
  at the first insertion, so its style is in the first commit. An exit leaves a ghost, which
  `getFirstChild` and `getNextSibling` hide from Solid's reconciler; its handler runs in a
  microtask under an owner of its own, after the flush's disposals and before the commit. The
  presets drive one progress value with a `createUIMemo` per style key
  (`packages/animated/src/transitions.ts`).
- **Shared transitions**, in JS before commits: an arriving view measures its counterpart's
  committed rect (`HostNode.measureCommitted`, or the rect of one removed in the same flush) and
  hands it to native with the config (`setSharedStart`) right after its `createNode`. On the
  Insert, the animator converts the rect to the native parent's coordinates (Fabric flattens
  layout-only views, so the native parent can be an ancestor of the shadow one). It reads the
  counterpart's props from its Update's or Delete's old view in the transaction, since JS may
  hide it in the same commit. The morph is a fifth
  channel interpolating the props that differ (decision 28). Crossfades, scopes and screens:
  decisions 29–31.
- **Overlay**: one view per surface (`surfaceOverlays()`): absolute, filling the root,
  `pointerEvents: "none"`, always the root's last child, `nativeID`
  `__solidTransitionOverlay`. An Insert that starts a flight is rewritten: a placeholder (a plain
  View with a fresh tag) takes the view's index, and the view goes into the overlay with its
  frame shifted. The pass tracks the placeholder through later Inserts and Removes, and lands
  the view at its index when the animation ends.
- **Progress**: the graph's `drive` op sends a UI value to native (`LayoutAnimator::setProgress`)
  instead of JS. Channels track `from + (to - from) * p`; a retarget at `p` sets
  `from = (current - target * p) / (1 - p)` so the view stays put.
- **Presence**: `popLayout` pins the ghost; `sync` and `wait` don't. `wait` holds back new
  children (a held child isn't built) until the last ghost's `done`, then runs their enterings.
  Solid inserts a replacement before it removes what it replaces, so an exit also holds the
  parent's children that have no ShadowNode yet.

## Decisions

What was chosen, why, and the main alternative.

1. **Layout transitions are stepped in C++, not in worklets.** Stepping each view in a worklet
   is most of Reanimated's cost ("Cost"). The price is described easings (decision 2).
   *Alternative:* one worklet call per frame for every view.
2. **Custom easings are refused for `layout`**, with an error that says why. *Alternative:*
   sample the easing on JS into a lookup table sent with the config.
3. **The config reaches native before the view's first commit** (decision 26), so the commit
   that changes a frame finds it; the pipeline (decision 22) orders the rewrites.
4. **Retargeting**: a timing restarts from where the view is, at speed 0, for the full
   duration; a spring keeps its velocity; the delay applies only to a fresh start. Restarting an
   eased curve from rest visibly stops and goes. *Alternative:* scale the duration by distance.
5. **Frame mode is the default**: one layout, then interpolated frames, which retarget
   naturally (Reanimated's `LinearTransition`, Core Animation, `ChangeBounds`, RN's
   `LayoutAnimation`). `position()` and `reflow()` (as Compose's `animateBounds`) are opt-in.
6. **Reflow pins Yoga sizes through its own commit hook**, not the AnimationBackend's registry,
   which can't reliably forget a prop (decision 11). It costs a second layout per React commit
   while a reflow runs (O(dirty)). *Alternative:* animate `height` from JS on a native size
   notification: a frame late.
7. **Reflow commits mount synchronously, and a thread-local flag marks their pulls**, so other
   configured views tell "moved by a reflow" (follow) from "a new target" (animate). With
   asynchronous pulls they would chase a frame behind; Android pulls synchronously.
8. **Entering runs synchronously at the first insertion, under the view's owner**: its UI values
   live as long as the view, and its start values are in the first commit, so there's no
   opacity-0 frame. A move doesn't run it again.
9. **Entering and exiting style is laid over the view's own**, the animation's transform first
   (`[...anim, ...own]`), so `ZoomIn` scales a rotated view around its center. An exit starts
   from the view's own style. *Alternative:* continue from the presented values, which needs
   reading UI values back.
10. **Exits are ghosts in the renderer**, pinned `position: absolute` and kept at their index
    (re-appending would change their z-order). The renderer owns the tree, so it just keeps the
    node; Reanimated under React infers exits from Fabric's mutations and shifts later indices.
    *Alternative:* keep the ghost in the flow, which is `presenceMode="sync"` (decision 21).
11. **A removed UI-owned style key is set to an explicit default, not null** (`RESET_VALUES`,
    `packages/animated/src/graph.ts`), as when an entering view's own style takes over at
    `done()`. In RN 0.88 (Expo SDK 58) the AnimationBackend's registry drops a null merged into a
    pending entry, and the next JS commit restores the old value (a row could stay at opacity 0).
    RN 0.89 keeps the null. Keys without a default still send null.
12. **Shared transitions measure in JS, before the commit.** The arriving view flies in the
    overlay (decision 18); the source isn't copied but hidden (opacity 0 in the commit that
    starts the flight) until native reports the landing (`onSharedEnd`). A counterpart that flies
    back is lifted too (decision 27), so it draws above an exiting screen. *Alternative:* hide
    the source natively, which every JS commit to it would have to repeat.
13. **Slides use the window's size** (`Dimensions`). *Alternative:* the parent's frame, a measure
    per transition.
14. **`measure` returns the final layout while a view animates**: transitions change the mounted
    views, not the shadow tree.
15. **Moving a node to another surface throws.** A move within a surface keeps its native view.
16. **Reordered children are appended one by one** (`build` in `packages/renderer/src/host.ts`)
    when the child count is unchanged. Yoga takes a same-length list as clean when each child's
    style matches the old one at that index, so reversed identical rows would keep their old
    frames; `appendChild` dirties the parent, as React does. `completeRoot` can't, so top-level
    reorders of identical views are still affected.
17. **Prop handlers registered late take over existing values.** Metro's inline requires can
    load the transitions module after views set `sharedTransitionTag`; `registerPropHandler`
    moves such props from native to the handler. The package also loads the module from
    `native.ts` (in `index.ts`, Babel's lazy imports would merge it with the re-exports).
18. **Flights draw in a per-surface overlay by rewriting mutations, not through the JS tree.**
    The live native view moves into the overlay and back, while the shadow tree and JS keep it in
    its parent: it keeps its state (a ScrollView's offset) and its layout, as with Android's
    `ViewOverlay` or the web's `::view-transition`. The overlay is a real view in the JS tree,
    since only JS commits grow the shadow tree; built last, it draws above the dev overlay.
    *Alternatives:* a native window outside Fabric; moving the node in JS (changes layout);
    bitmap snapshots (lose live content).
19. **The overlay is found by its nativeID, in the commit that makes it.** The first shared
    flight often comes in that commit, so the pipeline queues inserts into the overlay after its
    Create and Insert.
20. **Progress is a native drive per node**, ids shared with the graph. Values from before the
    animation began don't count (`armedAt`); otherwise the last gesture's 1 would end the next
    transition at once. Linear unless `.easing` is given. *Alternative:* a JS commit per touch
    move.
21. **Presence is a prop on the parent, not a component**: only the renderer knows its ghosts.
    Held children aren't built, so they're absent natively and from layout but keep their place
    for Solid. *Alternative:* a `<Presence>` component like `AnimatePresence`, which would have
    to own mounting that Solid's reconciler does.
22. **One mount pipeline, owned by the renderer.** Fabric runs `MountingOverrideDelegate`s in
    registration order and the rewrites depend on order (reparenting, animator, overlay), so the
    pipeline is the only delegate and `pullTransaction` fixes the order. It doesn't take
    `UIManager::setAnimationDelegate`: its single slot would disable RN's `LayoutAnimation`.
23. **Transition config isn't sent as props.** `rawProps` holds only the latest update's keys, so
    a re-inserted view would lose its config, and iOS doesn't keep raw props. Decision 26 instead.
24. **The mount rewrites are checked by randomized tests**: random trees and moves, diffed like
    Fabric, on a fake Android mount layer with its rules (a parented view can't be inserted, a
    Remove checks the tag at its index, Deletes last). Among what they hold: a moved view's
    Update goes after its Insert, and Removes hoisted ahead of an Insert go before the first
    Insert into that parent.
25. **Views with transition props aren't a component type of our own.** A node's type is fixed
    when it's made, so Views configured later, Text and Image would still need another channel,
    and animated would become an Android library with an iOS component view.
26. **Transition config is a native table keyed by the node's ShadowNodeFamily**
    (`LayoutAnimator::setTransition`, `setSharedStart`), written synchronously from JS right
    after the node's `createNode`, so it's there before any pull of its commit. The family is the
    identity Fabric keeps across clones, and the renderer keeps it while the node lives. It works
    for any component at any time, and entries hold the family weakly. Cost: the table isn't
    tied to a tree revision; on iOS (later pulls) a config can apply one commit early.
    *Alternatives:* a slot on `ShadowNodeFamily` (needs React Native from source);
    `enableAccumulatedUpdatesInRawPropsAndroid` (Android only, app-wide).
27. **The pipeline keeps a copy of the native tree** (`OverlayLifts::observe`), built from the
    mutations it sends, to lift a view that's already mounted: Fabric's mutations give a native
    parent and index only on Insert and Remove, and the shadow parent may be flattened.
    *Alternative:* re-implement Fabric's flattening rules.
28. **Shared flights morph props through `cloneProps`, over the view's own raw props.** Each
    frame's Update sets typed fields and raw props, so it reaches Android either way. Raw props
    are merged first (a view created mid-flight would otherwise lack its background), and a
    landing resets every prop a flight may set (opacity, background color, radii, transform).
    *Alternative:* morph in JS, which can't reach a popped screen's views.
29. **A crossfade keeps a deleted counterpart as copies.** react-native-screens keeps a popped
    screen's views attached for its exit, so they can't go into the overlay; the pipeline
    (`keep`, `release`) inserts copies with new tags there and routes the view's Updates to
    them. The counterpart stays opaque until the last fifth: a symmetric crossfade shows through
    halfway, and Android has no `plus-lighter` blending across siblings.
30. **A flight between screens follows the screen's transition progress.** The animator listens
    natively to `topTransitionProgress` (JS still gets it), and a flight starting in a
    transaction that creates or deletes an `RNSScreen` follows the incoming screen's progress,
    without its own easing. It holds until the first event (about 45 ms) and runs on its own
    clock if none comes within 300 ms. *Alternative:* listening in JS, a frame late at best.
31. **Shared tags match within a scope** (`SharedTransitionScopeContext`, in core because
    navigation doesn't depend on animated). A scope is a group and a key; views match in the same
    group when it pairs their keys. The stack pairs each screen with itself and the two screens
    of the latest push or pop; `SharedTransitionBoundary` pairs everything; views outside any
    scope match app-wide. Between different keys a flight crossfades unless its style sets
    `crossfade`. *Alternative:* app-wide tags, where a screen deep in the stack could match.

## Workarounds for React Native

Moves and the overlay rewrite Fabric's mutations after its diff, relying on ordering details
Fabric doesn't promise; Reanimated works at the same layer, and the randomized tests
(decision 24) guard it. Each gap below has a workaround here that a small upstream fix would
remove:

| Problem | Upstream fix | Workaround it removes |
|---|---|---|
| RN 0.88's registry drops nulls (`AnimatedPropsRegistry.cpp`) | done in RN 0.89 | `RESET_VALUES` (decision 11), once Expo apps are on 0.89 |
| A family's parent is set once (`ShadowNodeFamily::setParent`) | let it change on a move | "a moved view can't reflow" |
| Yoga takes a reordered list as clean | compare children by identity | appending one by one (decision 16) |
| Fabric can't reparent | Remove + Insert across parents in the differ and Android's mount layer | `keepMovedViews` |

React Native isn't patched: the app uses its prebuilt Android library, so a C++ change means
building React Native from source and rebasing every release.

## Limitations

- **iOS**: not built. The config table needs nothing per platform; on iOS a config can apply one
  commit early (decision 26). Across navigation: swipe-back can lift views at
  `onWillDisappear`, scrub by `onTransitionProgress` (decision 30) and land them on
  `onGestureCancel`; modals present above the root view, so they need an overlay per
  presentation, which the lift already takes as a parameter. Progress events come from the main
  thread there too, so decision 30's listener carries over.
- **Reflow**: views only. A view moved to another parent can't be pinned (its family's parent is
  set once), so it doesn't animate.
- **Overlay**: only moves to another parent, shared arrivals and fly-backs, and crossfade
  counterparts are lifted; frame changes within a parent aren't.
- **Exits**: a ghost pinned from Yoga's frame isn't checked under transformed or scrolling
  parents.
- **Presence**: a shared transition on a held child measures its counterpart at the hold, not
  the release.
- **Progress**: keeps the frame loop running until the value reaches 1, even when it doesn't
  move. No predictive back: the value has to come from a gesture the app handles.
- **Across navigation**: Android's predictive back can't scrub a flight (react-native-screens'
  stack has no in-app predictive back; Back is an animated pop, which flights follow). A pop
  native starts itself reaches JS only after its animation, so the stack routes Android's toolbar
  arrow through JS (`nativeBackButtonDismissalEnabled={false}`). A flight lands at its view's
  final position: it arrives as the screen's slide ends rather than riding along.

## Checking on device

```sh
# release build: cd apps/example/android && ./gradlew installRelease
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list        # or accordion, shared, interactive, presence, config, keyframes; list:manual for no timer
adb shell am start -n com.solidexample/.MainActivity --es screen layout --es scenario moves           # reparenting + layout
adb shell am start -n com.solidexample/.MainActivity --es screen stack --es scenario shared           # across navigation; or modal
node apps/example/scripts/layout-bench.mjs                                                            # frames vs Reanimated
pnpm test:cpp                                                                                         # the mount rewrites (--device: on the emulator)
```

Timed scenarios log the animator's counters (`stats={...}`) when they end, and all run clean on
the Android emulator. `config` covers what native does to a configured view (a config in a
commit of its own, remove and re-insert, `layout` set late, a Text); `stack shared` and
`stack modal` cover flights over sliding screens and sheets. The stack's push and pop are also
end-to-end tests (`pnpm test:e2e`, docs/testing.md).

## Cost

`layout-bench.mjs` runs the `layout` screen's `boxes:<n>` scenario: n boxes whose width toggles
every second, each toggle an 800 ms transition for every box, against Reanimated 4.8.1's
`LinearTransition` with the same easing. Android emulator, release builds, RN 0.88.1, 8 s
windows; times are p50/p90 ms, and `dropped` includes a 200 ms idle gap each second.

| app | n | fps | dropped | anim | CPU process |
|---|---|---|---|---|---|
| solid | 50 | 47 | 21.7% | 0.7/0.9 | 16.6% |
| react | 50 | 42.2 | 29.8% | 4.6/5.3 | 32.2% |
| solid | 800 | 47.1 | 21.7% | 2.5/3.2 | 41% |
| react | 800 | 37.8 | 37.1% | 14.1/15.1 | 97.9% |

At 800 boxes the animator's whole frame is about 2 ms on the main thread (about 2.4 µs a view),
and solid stays on 16.9 ms frames while Reanimated drops to every second or third vsync. Not
measured: reflow mode (a commit and a layout per frame by design) and iOS.
