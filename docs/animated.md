# @solid-native/animated: values on the UI thread

M3's core (architecture §6, §10). UI values live on the UI thread, update every frame without
JS, and drive view props directly. JS hands values over with `toUI`; they reach the screen in
the same frame as the JS changes made alongside them (§9.1).

```tsx
import { createUIMemo, createUIValue, toUI } from "@solid-native/animated";

const scroll = createUIValue(0); // set from the UI thread, e.g. a scroll or gesture worklet
const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
const height = createUIMemo(() => {
  "worklet";
  return compact() ? 56 : Math.max(56, 140 - scroll());
});

<View style={{ height, opacity: scroll, transform: [{ translateX: scroll }] }} />;
```

## API

- `createUIValue(initial)`: a value on the UI thread. Inside worklets, `x()` reads it
  (tracked) and `x.set(v)` sets it; what depends on it updates this frame. From JS, `x.set(v)`
  sets it with the next commit. JS can't read it.
- `createUIMemo(worklet)`: a derivation on the UI thread, with Solid-style dynamic tracking:
  it depends on what it read last time. Read-only.
- `toUI(fn)`: a JS expression mirrored to the UI thread. Each change arrives with the commit of
  the task that made it.
- **Style values.** A style key whose value holds UI values (`opacity: x`,
  `transform: [{ translateX: x }, { scale: 2 }]`) is driven from the UI thread and never sent in
  the JS commit. Layout props (`layout-props.ts`) are committed to the shadow tree; the rest are
  written straight to the view.
- **Lifetimes.** Values, memos and a node's bindings are disposed with the reactive owner that
  created them.

Not yet: `toJS`, springs and timing (`withSpring`, `withTiming`), gestures, scroll handlers on
the UI thread, colors from UI values (static colors in UI-owned keys work), and the
compile-time error for JS signals read in worklets (§9.3).

## Setup

The app needs `react-native-worklets` 0.14 (and its Babel plugin) and two React Native feature
flags, set before React Native starts (`apps/example/.../MainApplication.kt`):
`useSharedAnimatedBackend`, which creates RN's C++ `AnimationBackend`, and, on Android,
`cxxNativeAnimatedEnabled`, without which direct view writes are dropped. Without the
backend, the first UI value throws. The package's C++ module, SolidUI, is autolinked like
the renderer's. Worklets' import of `react-native`'s index needs the Metro redirect in
`apps/example/metro.config.js`, or React gets bundled.

## How it works

**The graph** (`src/graph.ts`) runs on the worklets UI runtime as one installed worklet:
values, memos and bindings (one per node with UI-owned style keys), with push-pull
invalidation: a write marks memos stale and bindings dirty; a flush, at the end of the UI
runtime's current job, reruns dirty bindings, which pull memos.

**Handles.** On JS, a UI value is a function (so `x()` type-checks in worklets). Worklets
would copy a plain function as a call back to JS, so each handle is mapped
(`setSerializableMapping`) to an object that a custom serializable turns into the graph's
reader on the UI runtime (`src/native.ts`).

**Native** (`cpp/SolidUIModule.cpp`). The graph hands `[target, props, layout]` updates, as raw
props, to RN's `AnimationBackend`: layout props through a shadow-tree commit from the UI
thread, the rest straight to views. The backend's registry and commit hook keep UI values over
later JS commits (docs/ui-thread-spike.md).

**JS to UI** (§9.1). JS's changes (`set`, `toUI`, new and changed bindings) wait for the
renderer's commit. Then, in the same rendering update (the renderer's `afterCommit`), they're
delivered with `runOnUISync`. On the UI thread, a commit goes first: it mounts the JS commit
right away, so the direct writes that follow can't show before it. A task that only sets UI
values still gets a rendering update.

**Keys stay UI-owned.** Once a node's style key has held a UI value, later values of that key
(static ones too) go through the UI thread. Otherwise the backend's registry, which re-applies
the last UI value to every JS commit, would hide them. A removed key is sent as `null`, which
resets the prop and makes the registry forget it.

## Two React Native behaviors this depends on

- **Android pins directly written props.** Once a view's prop has been written directly
  (`synchronouslyUpdateViewOnUIThread`), Android lays the last direct value over every later
  commit's value for that prop, until a direct write sets it to `null` or the view is deleted
  (`SurfaceMountingManager`, flag `overrideBySynchronousMountPropsAtMountingAndroid`, on by
  default). So a non-layout prop must always take the direct path, even in a batch that also
  commits. Found on the demo: a box written directly while the header was static froze as soon
  as the header animated again and the whole batch went through a commit.
- **On Android, the commit path only carries layout props and raw props**
  (docs/ui-thread-spike.md, "Same frame"). Everything is sent as raw props.

## Checked on the emulator

- **Demo** (`--es screen animated`, `src/AnimatedDemo.tsx`): a header whose height is a UI memo
  of a `toUI` value and a UI value moved every frame by a worklet, and a box whose translateX
  and opacity follow the same value. Height (a commit per frame) and translateX (a direct write)
  stayed in step on every screenshot. Toggling `compact` from JS, blocking JS for 3 s, and
  removing and re-adding the box all behave.
- **Same frame** (`--es screen frame --es scenario toUI[:width][:busy<ms>]`): box B's translateX
  or width is a `toUI` of the step that changes box A's opacity in the JS commit. No drawn frame
  disagreed, for 0, 8 and 100 ms of work after the change (400 steps; 271 at 100 ms).
- **No regressions** in `pnpm bench`: one commit and one mount per scenario; creating 1,000 rows
  takes 167 ms, clearing them 16.7 ms.

## Costs and limits

- Each task that hands values to the UI thread blocks JS once on `runOnUISync`, while the UI
  thread applies them. If the UI thread were ever waiting on JS at that moment, they would
  deadlock. Whether any RN path makes the UI thread wait on JS hasn't been checked; it's the
  main risk to watch.
- The backend's registry keeps a node's family after the node is gone, and its commit hook
  visits them on every JS commit (it only clears per surface). Unbinding removes the props but
  not the family.
- Bindings of nodes not yet committed wait for their first commit.
- iOS: the podspec and provider are written but have never compiled, and whether iOS needs the
  same split of paths is unknown.
