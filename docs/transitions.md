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
Transitions) has three tabs: a list, an accordion with every layout mode, and shared tiles.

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
| `.reflow()` | animates the size through layout: children and siblings lay out again each frame |

The three modes:
- **frame** (default): the origin and size animate, and children keep their final layout. A
  growing card shows its final content at once, clipped or stretched. This is the cheap mode: no
  layout per frame.
- **position**: the size snaps and the origin animates. Use it for content that mustn't stretch,
  such as text or images.
- **reflow**: the size animates through Yoga. Each frame commits a pinned size and lays the tree
  out again, so the content rewraps and siblings follow exactly (accordions). It costs a commit
  and a layout per frame for each surface it runs on, so keep it to a few views. The origin
  animates as in position mode.

The view gets `collapsable: false`: it needs a native view of its own.

### `entering` and `exiting`

| presets | |
|---|---|
| `FadeIn`, `FadeInUp`, `FadeInDown`, `FadeInLeft`, `FadeInRight` | opacity from 0 to the view's own opacity, plus a 25 dp offset |
| `FadeOut`, `FadeOutUp`, ... | the reverse |
| `SlideInLeft`, `SlideInRight`, `SlideInUp`, `SlideInDown` | from off the window |
| `SlideOutLeft`, ... | to off the window |
| `ZoomIn`, `ZoomOut` | scale from 0 to 1, and from 1 to 0 |

Builders: `.duration(ms)`, `.easing(fn)`, `.delay(ms)`, `.springify(config?)`, `.damping()`,
`.stiffness()`, `.mass()`, and `.withCallback((finished) => ...)`, which runs on JS.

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

A view mounted while another with the same tag is on screen flies from that view's rect. It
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

- **`layout`**: `packages/animated/cpp/LayoutAnimator.cpp`, a `MountingOverrideDelegate` on every
  surface.
  - The prop sends the view's config by tag (`SolidUI.setLayoutTransition`). In
    `pullTransaction`, an Update that changes a configured view's frame is mounted at the frame on
    screen, and an animation starts towards the new one. So is a Remove + Insert of the same tag.
  - Each frame, the AnimationBackend's frame callback asks the animating surfaces for a
    mount-only pull (`notifyDelegatesOfUpdates`: no commit, no layout, no diff). The pull then
    appends an Update for each view's next frame.
  - Animations are stepped in C++: closed-form springs, timing, and the described easings.
- **Reflow**: the animator is also a `UIManagerCommitHook`.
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
    (`HostNode.measureCommitted`), or takes the rect of one removed in the same flush. It sends
    that rect, in page coordinates, with `setSharedTransitionStart`.
  - On its Insert, the animator converts the rect to the new parent's coordinates and animates
    from there.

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
3. **The config is sent after the view's first commit.**
   - That commit doesn't animate anyway. It also registers the animator after the renderer's
     reparenting pass (`packages/renderer/cpp/Reparenting.cpp`), which must see mutations first:
     MountingOverrideDelegates run in registration order.
   - *Alternative:* an explicit ordering API in the renderer's module. That's more coupling for
     the same result.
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
12. **Shared transitions measure in JS, before the commit**, and fly the new view in its own
    parent. There is no overlay, and the source view is neither hidden nor copied.
    - It's simple, and it works for same-screen swaps, grid → detail and back.
    - Limits: the flying view draws in its parent's z-order, so earlier siblings' content can
      cover it. Its parent's clipping applies too.
    - *Alternative:* research section E's root overlay, moving the live subtree into a carrier
      the renderer owns. Native reparenting (a2c81b8) makes that feasible.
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

## Limitations

- **iOS**: not built or checked. Everything here is Android only so far.
- **Reflow**: views only (the `ViewKind` trait; the props are static_cast, since RTTI doesn't
  match across libraries).
  - A view whose `flex` decides its size can't be pinned; flex wins.
  - Reflow relies on `ShadowNodeFamily`'s parent link, which is set once, when the view is first
    appended. A view moved to another parent can't be pinned (no animation).
- **Z-order**: views moving across parents, and shared transitions, draw in their parent's
  order (decision 12).
- **Re-inserting a view while its ghost exits** makes a new view. The ghost finishes; the exit
  isn't reversed.
- **`<Presence mode>`**: there is no exit-before-enter sequencing.
- **Interactive transitions** (driven by a gesture's progress, predictive back): not done.
  Research section E, step two.

## Checking on device

```sh
# release build: cd apps/example/android && ./gradlew installRelease
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list        # or accordion, shared
adb shell am start -n com.solidexample/.MainActivity --es screen transitions --es scenario list:manual # no timer
adb shell am start -n com.solidexample/.MainActivity --es screen layout --es scenario moves           # reparenting + layout
node apps/example/scripts/layout-bench.mjs                                                            # frames vs Reanimated
```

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
