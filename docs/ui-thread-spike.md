# UI-thread values: spike results

A time-boxed spike to test the assumptions architecture §6 and §9 make about M3, before
M2's work is built on them. Spike code only, in the example app: `SolidUISpike.cpp` (C++ module),
`src/UISpike.tsx` and `src/SameFrame.tsx` (screens), `FrameSampler.kt`, and the flags in
`MainApplication.kt`. Android emulator, release
build, RN 0.88.1, `react-native-worklets` 0.14.1.

## Questions and answers

| Question | Answer |
|---|---|
| Can a React-free app drive a view's props from the UI thread? | Yes, through RN's own C++ `AnimationBackend`. |
| Do our JS commits overwrite UI-thread values? | No. The backend's commit hook re-applies them to every commit, ours included. |
| Do UI-thread values keep updating while JS is blocked? | Yes, for both non-layout and layout props. |
| Does `react-native-worklets` run without React? | Yes, with one Metro redirect. |
| Can a worklet produce the values each frame? | Yes, at 60 per second, on the UI thread. |
| Can a JS change and a UI value land in the same frame? | Yes, if the value is pushed right after the renderer's commit, as raw props or a layout prop. See "Same frame". |

## What RN 0.88 provides

`react/renderer/animationbackend` is a C++ animation backend:

- `AnimationBackend::start(callback)` calls `callback(timestamp)` on the UI thread every
  frame (`AndroidAnimationChoreographer`). The callback returns mutations: node family, tag,
  props built with `AnimatedPropsBuilder`, and whether they affect layout.
- Non-layout mutations go to `UIManager::synchronouslyUpdateViewOnUIThread`: straight to the
  native view, no shadow tree commit.
- Layout mutations are committed to the shadow tree from the UI thread
  (`ShadowTree::commit` with `cloneMultiple`), so Yoga lays them out.
- An `AnimatedPropsRegistry` keeps the latest animated props per node, and a
  `UIManagerCommitHook` applies them to every commit. That's why a JS commit built from our
  JS mirror (which knows nothing of the animated values) doesn't reset them.
- `pushAnimationMutations(callback)` applies one batch immediately, on the calling thread.

It's off by default. The app turns on two flags (`MainApplication.kt`):

- `useSharedAnimatedBackend` creates the backend (`Scheduler.cpp`).
- `cxxNativeAnimatedEnabled`: without it, Android's binding drops non-layout updates
  (`FabricUIManagerBinding::schedulerShouldSynchronouslyUpdateViewOnUIThread`). It also
  switches RN's Animated to its C++ implementation, which a React-free app doesn't use.

The flags are set with `dangerouslyForceOverride`, after `loadReactNative`, using a provider
that delegates to the stable defaults. Every API the spike uses is exported from
`libreactnative.so` and its headers ship in the prefab.

## Method

The spike screen (`adb shell am start -n com.solidexample/.MainActivity --es screen ui --es
scenario <mode>`) shows an 80×80 dp box. Half a second in, the box's translateX (non-layout)
or width (layout) starts following a 2 s wave between 100 and 300 dp. Meanwhile JS recolors
the box every 400 ms, each a commit that clones it. At 4 s JS blocks its thread for 3 s. At
12 s the animation stops. A script takes about five screenshots a second and finds the box
by color.

Modes:

- `transform`, `width`: the per-frame callback is C++ (`AnimationBackend::start`).
- `worklet`, `worklet-width`: a worklet on the UI runtime computes the value in its own
  `requestAnimationFrame` loop and calls `push(value)` on a C++ host object. The object calls
  `pushAnimationMutations`, which applies the value on the calling thread. Worklets pass host
  objects into the UI runtime by reference, so the same C++ object serves both runtimes.

## Results

All four modes behaved the same:

- **The box follows the wave over its whole range:** 264–788 px, which is 100–300 dp at this
  emulator's 2.625 density, in both translateX and width.
- **JS commits don't reset the animated value.** The box changes color every 400 ms while its
  position or width keeps following the wave, with no snap back to 0 or to 80 dp.
- **Blocking JS doesn't stop it.** For the 3 s block the color freezes (JS can't run) but the
  box keeps moving.
- **After stop, the last value stays.**
- **Worklets run on the UI thread at frame rate.** Pushes come from the process's main thread,
  about 60 per second (661 in 11 s).
- **No crashes.** One commit per tap still holds, and creating and clearing 1,000 rows still
  takes 172 / 17.5 ms.

## React-free worklets

`react-native-worklets` has no React imports. It lists React as a peer dependency, though,
and imports `TurboModuleRegistry` from the `react-native` package index. Metro bundles
everything that index can load, React's renderers included. `metro.config.js` resolves that one
import, for worklets only, to `shims/react-native-for-worklets.js` (now every library's, to
`@solid-native/metro-config`'s `react-native-without-react.js`). Then `pnpm check:bundle`
passes. Worklets adds about 400 KB to the release bundle.

Worklets' Babel plugin (`react-native-worklets/plugin`) works alongside Solid's: `'worklet'`
functions in TSX files compile, and their closures capture host objects.

## Same frame

Architecture §9.1: a value JS hands to the UI graph must reach the screen in the same frame
as the commit that goes with it. Checked with the `frame` screen (`src/SameFrame.tsx`) and a
per-frame sampler (`FrameSampler.kt`):

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen frame --es scenario <when>:<kind>[:busy<ms>]
adb logcat -s FrameSampler:I
```

Every 20–60 ms (400 steps), one JS task changes box A's opacity through an ordinary commit and
box B's translateX or width through the path under test. Both encode the same step. The sampler
reads both views right before every drawn frame (`OnPreDrawListener`, after that frame's
mounting) and logs a `MISMATCH` when they disagree. `busy<ms>` keeps the task running after its
changes, so anything mounted during the task gets a head start on the commit.

B's value goes through `AnimationBackend::pushAnimationMutations` from the JS thread, on the
commit path (`hasLayoutUpdates`). The direct path, `synchronouslyUpdateViewOnUIThread`, is
UI-thread only on Android (`FabricUIManager` asserts it). Emulator, release build; mismatched
drawn frames, over 400 steps (the 100 ms runs were stopped after 271):

| When B is pushed | What | Gap after push | Mismatches |
|---|---|---|---|
| Control: B is an ordinary prop in the commit | translateX | 0 / 8 / 100 ms | 0 / 0 / 0 |
| During the task, before the commit | typed translateX | 0 | 380, B never moves |
| During the task, before the commit | raw translateX, width | 0 / 8 ms | 0 / 0 |
| During the task, before the commit | width | 16 / 32 / 100 ms | 394 / 400 / 271 (every step) |
| During the task, before the commit | raw translateX | 100 ms | 271 (every step) |
| In the rendering update, after the commit | raw translateX, width | 0 / 8 / 100 ms | 0 / 0 / 0 |

What this shows:

- **Pushing during the task is a race.** The backend commits with `mountSynchronously`, so
  the value mounts at once and the JS commit follows at the end of the task. When the rest of
  the task takes more than about a frame, B is drawn one frame ahead of A on every step. It
  only looks fine when the task is short.
- **Pushing right after the renderer's commit, in the same rendering update, holds.** The push
  mounts the latest revision, which already includes the JS commit, so both arrive in one
  mount. It held for every task length tried.
- **On Android, the commit path only carries layout props and raw props.** A typed
  non-layout prop (`AnimatedPropsBuilder::setTransform`) changes the C++ props, but Android's
  mount sends views the raw props, so the view never sees it. Raw props
  (`AnimatedPropsBuilder::rawProps`) and layout props (through Yoga) arrive. The commit hook
  keeps raw props too.

So the design for values JS hands to the UI graph (`toUI`): the renderer keeps the pending
values with the task's other changes. In its rendering update, it commits, then pushes them
through the backend's commit path as raw props. A task that only sets UI values, with no tree
changes, must still schedule the rendering update.

## What this means for M3

- **The UI-thread value graph doesn't need Reanimated, or its own commit hook.** RN's backend
  already does the hard parts: frame callbacks, the split between sync updates and layout
  commits, and keeping animated values over JS commits. M3's C++ can be a thin layer: Solid
  UI values, as worklet-side state, pushing mutations.
- **Two feature flags are a dependency.** They're named "unstable"/"experimental" in RN.
  Pin the RN version and check them in CI against nightlies (architecture §9.7).
- **Node identity:** the backend works on `ShadowNodeFamily`, which stays the same across
  clones. Our `HostNode.shadow` changes on every clone, but any version gives the family, so
  a binding can take a `HostNode` (§9.5: start only after the node's first commit).

## Open

- **Same frame on iOS.** The check above is Android only. iOS mounts differently, and reads
  typed props, so the typed-prop gap may not exist there.
- **Gestures.** Not tried. RN Gesture Handler's JS API is React components; driving UI values
  from touches on the UI thread needs either its native side without its JS API, or our own
  native touch hook.
- **iOS.** Untested, as for everything else. Whether iOS drives the backend's frames the
  way `AndroidAnimationChoreographer` does wasn't checked.
- **Stopping and teardown.** The spike's worklet loop stops on a timer. A real design needs
  owner disposal to stop worklet loops and backend callbacks (§9.4). Hot reload during an
  animation wasn't tried.
