# Benchmark

How Solid Native's performance is measured, and the latest numbers. The results are JSON files
in `benchmarks/`. Every run here is a release build on one Android emulator: AVD `vox_pixel`
(`sdk_gphone64_x86_64`, Android 16, x86_64) on an Intel Core Ultra X7 358H host, RN 0.88.1. The
emulator isn't a phone (x86_64, host load leaks in), so compare runs on the same AVD and host
only, and treat absolute times as relative. No physical device or iOS numbers exist.

Layout transitions have their own benchmark: docs/transitions.md, "Cost".

## The renderer

### Running it

With an emulator or device connected (`adb devices`):

```bash
JAVA_HOME=/path/to/jdk-17 pnpm bench --build --label my-run
```

- `--build` builds and installs the release APK. Without it the script uses what's installed and
  warns if it's a debug build. Debug numbers aren't comparable (one debug run: `counter`'s JS
  time 4.05 ms against 1.98 in release).
- `--label` names the output file, `benchmarks/<label>.json`.
- `--startup N` sets how many cold starts to time (default 10, 0 skips them).
- `--scenario NAME` runs one scenario.
- `--react` measures the React version instead (see "Compared with React").

A full run takes about 3 minutes plus the build. It leaves `log.tag.SolidMount` at DEBUG, which
turns on commit logging; `adb shell setprop log.tag.SolidMount INFO` turns it off.

### How it measures

The `bench` screen (`apps/example/src/Bench.tsx`) runs each scenario: it mounts the scenario's
view, then runs 5 warm-up steps and 30 measured ones. A step is one batch of signal writes in its
own timer task, 150 ms apart (600 ms for creating 1,000 rows). Scenarios use only components and
signals, never the binding.

Timestamps, all on the device's monotonic clock in ms:

- the bench: `t0`, just before the step's writes;
- the renderer's `observeCommits`: `start`, `built` and `end` of each commit (`host.ts`);
- the native `MountLogger` (`apps/example/android/.../MountLogger.kt`): `schedule` when a commit
  produces a mount transaction, `mount start/end` when the UI thread runs it.

`apps/example/scripts/bench.mjs` matches them per step:

| Metric | From → to | What it is |
|---|---|---|
| flush | `t0` → commit `start` | Solid's reactive flush, including the host ops on the JS mirror. |
| build | `start` → `built` | Building ShadowNodes: `createNode`/`clone*` over JSI for dirty paths. |
| fabric commit | `built` → `end` | `completeRoot`: Fabric's commit, Yoga (with text measurement) and diff, on the JS thread. |
| layout, diff | Fabric's telemetry | The layout and diff parts of the commit, from RN's `ReactMarker`, in whole ms. |
| js | `t0` → `end` | Total time on the JS thread. |
| to scheduled | `t0` → last `schedule` | Until native schedules the mount. Needs no commit hook, so it compares renderers. |
| mount | mount start → end | The UI thread applying the mount items. |
| total | `t0` → last mount end | Until it's on screen (before the frame is drawn). |

It also records the commits, schedules, mounts, ShadowNodes created and cloned, and "layout
nodes" (`FABRIC_LAYOUT_AFFECTED_NODES`) per step; each is the same in every run. Startup is timed
over cold launches: process start → bundle start → first commit → first mount.

Results report median, p95 and min of the 30 steps. The same scenario on the same build varies
by about ±15% from run to run on this emulator (`list-create-1k` flush: 62, 74, 77 ms), so
compare alternating runs, not one each.

### Current numbers

`benchmarks/styling-after-emulator.json`, 2026-12-06, the code of commit 55f4644. Medians in ms:

| Scenario | js | flush | build | fabric commit | layout | diff | mount | total | created | cloned |
|---|---|---|---|---|---|---|---|---|---|---|
| counter | 1.86 | 0.46 | 0.16 | 1.24 | 1 | 0 | 1.26 | 17.7 | 0 | 6 |
| deep-50-prop | 1.36 | 0.46 | 0.71 | 0.18 | 0 | 0 | 0.49 | 16.8 | 0 | 54 |
| list-create-1k | 193 | 78.3 | 20.7 | 90.1 | 87 | 2 | 80.1 | 278 | 5000 | 4 |
| list-clear-1k | 17.5 | 12.2 | 0.06 | 5.43 | 0 | 3 | 5.83 | 38.9 | 0 | 4 |
| sheet-create-1k | 172 | 62.8 | 19.6 | 88.7 | 85 | 2 | 86.2 | 277 | 5000 | 4 |
| color-create-1k | 193 | 76.4 | 22.0 | 93.6 | 85 | 6 | 89.7 | 289 | 5000 | 4 |
| pressables-create-200 | 74.2 | 53.8 | 4.73 | 15.7 | 15 | 0 | 8.83 | 90.8 | 600 | 4 |
| pressables-clear-200 | 13.8 | 11.9 | 0.12 | 1.45 | 0 | 1 | 0.94 | 17.1 | 0 | 4 |
| list-append-1k | 51.2 | 1.66 | 3.57 | 45.9 | 42 | 3 | 0.70 | 66.7 | 5 | 4 |
| list-remove-first-1k | 21.7 | 1.39 | 5.09 | 15.3 | 7 | 5 | 3.50 | 36.5 | 0 | 4 |
| list-swap-1k | 16.5 | 1.56 | 4.30 | 10.6 | 2 | 6 | 30.2 | 63.1 | 0 | 4 |
| list-reverse-1k | 30.3 | 12.6 | 2.43 | 15.1 | 2 | 10 | 33.2 | 82.5 | 0 | 4 |
| list-update-every-10th-1k | 28.1 | 4.84 | 8.22 | 15.0 | 9 | 5 | 2.04 | 35.0 | 0 | 304 |

`sheet-*` is `list-*` with styles from a module-level `StyleSheet.create`; `color-*` adds four
colors a row. Startup, process start to first mount: 116 ms median
(`benchmarks/gestures-virtual-press-emulator.json`, the same day).

What they show:

- **One commit and one mount per step**, in every scenario (docs/architecture.md §9.2).
- **Build cost is per dirty path.** A change 50 levels deep clones 54 nodes in 0.7 ms; updating
  100 rows clones 304.
- **Most of a small update's total is waiting for the frame.** `counter` is on screen about
  17.7 ms after the write; 2 ms of that is JS.
- **Inserting a row re-measures every row's text.** Appending one row to 1,000 spends about
  42 ms in Yoga layout; removing one, 7. A simpleperf profile put 70% of the JS thread in
  `ParagraphShadowNode::measureContent` (Java's `TextLayoutManager.measureText` over JNI). The
  cost is linear in the list's length (append to ~50 / ~137 / 1,000 rows: 3 / 16 / ~45 ms of
  layout) and vanishes for texts with a fixed size. It isn't RN's 1,024-entry measurement cache
  overflowing. React pays it too. Why an insert changes the constraints sibling texts are
  measured with is open; Yoga's measurement caching is the place to look. `List` bounds it by
  keeping the mounted rows few.
- **Creating 1,000 rows** makes about 15,000 constant-time host-op calls. Replayed on the device
  without Solid, they take about 21 ms; the rest of the flush is reactive bookkeeping. Most of
  what's left is one effect per `Text` child: compiled JSX passes `{row.id}` as a getter whether
  or not it can change. Hermes interprets bytecode and doesn't inline, so call count is roughly
  cost.

### Decisions the renderer benchmark drove

- **Static props are set once in `View` and `Text`** (554f1c0). They read their props'
  descriptors: data properties (compiled JSX's static values) are set once, getters share one
  effect, and children get an `insert`. Merged or proxied props (`{...rest}`) still go through
  `spread`. Whether a `Text` is nested is decided by `insertNode` from its parent, not by a
  context provider. The 1,000-row create's flush fell from 143 ms to 57 at the time, and the
  100-row update's from 11 to 4.7.
  *Alternative:* pass every prop to `spread`, which makes an effect even when every prop is
  static.
- **Pressable text and `Pressable` attach their taps to one gesture host per window**, not a
  detector each (docs/gestures.md, decision 7). Wrapping every text with dynamic children in a
  context provider made `list-create-1k` 314 ms; a detector per `Pressable` added a host node
  each (800 nodes for 200 pressables instead of 600, about 100 ms total to mount against 75–81).
- **`StyleSheet` styles are static at compile time, and colors are cached** (docs/styling.md).
  A hoisted style compiled to a getter, so one effect per element: about 16 ms more per 1,000
  rows to create and 2.5 ms to clear than inline literals. Colors were parsed on every mount,
  about 2.5 µs each. Before and after, flush of `create 1,000 rows`, three alternating runs:

  | ms | inline | sheet | sheet + colors |
  |---|---|---|---|
  | before | 80, 64, 77 | 86, 87, 97 | 83, 86, 74 |
  | after | 80, 74, 81 | 66, 62, 62 | 72, 65, 63 |

  `benchmarks/styling-before-emulator.json` (commit 1461772) and `styling-after-emulator.json`.
- **Unchanged style keys skip conversion** (7ca558e). `card-opacity` changes `opacity` on 200
  views over a big sheet style with converted keys (`boxShadow`, `filter`, a transform string):
  total from 41–44 ms to 19.6–20.7 (`benchmarks/card-opacity-*-emulator.json`).

## JSI call costs

What one call into `nativeFabricUIManager` costs. `apps/example/src/JsiBench.tsx` times each
operation 2,000 times per round, median of 15 rounds; its nodes are never committed. Measured
2026-12-04 (dccfc2c):

```bash
adb shell am start -n com.solidexample/com.solidexample.MainActivity --es screen jsi
adb logcat -v raw -s ReactNativeJS:I | grep SolidJsi
```

| Operation | ns |
|---|---|
| JS function call | 4 |
| Read a number from the binding | 70 |
| Read a method from the binding (not called) | 246 |
| Call a trivial binding method, read once | 14 |
| Same, read on every call | 225 |
| `createNode` RCTView, no props | 3,122 |
| `createNode` RCTView, 2 style props | 3,821 |
| `createNode` RCTText, 2 style props | 6,178 |
| `createNode` RCTRawText | 1,511 |
| `appendChild` | 292 |
| `cloneNodeWithNewProps`, 1 prop | 3,323 |
| Encode one op into an `Int32Array` plus a props slot | 71 |
| One benchmark row (5 `createNode`, 5 `appendChild`), methods read once | 17,452 |

A simpleperf profile puts 55% of the JS thread in `UIManager::createNode`. About three quarters
of that is Fabric parsing props (`RawPropsParser` looks up every prop the component knows, so an
empty View still costs 3 µs); over a quarter of the parsing converts the JS object to
`folly::dynamic`, which Android keeps for its mounting layer.

- **Crossing into C++ is cheap; Fabric's node construction isn't.** The 10,000 calls that build
  1,000 rows cost about 0.14 ms in crossings.
- **Reading a binding method costs 16 times calling it**: `UIManagerBinding::get` compares the
  name against each method's and makes a new host function each time. `getFabric()` reads them
  once.

### Props from C++

`apps/example/android/app/src/main/jni/SolidBench.cpp` calls `UIManager::createNode` directly,
as a C++ binding would. The JSI screen runs it after the cases above (`cpp-*` lines). Two runs,
medians in ns:

| Variant | View, 2 style props | Text, 2 style props | One row |
|---|---|---|---|
| Stock binding, methods read once | 3,809 / 3,948 | 6,184 / 6,512 | 17,124 / 17,020 |
| Copy of the stock binding in our module (control) | 4,130 / 4,067 | 6,448 / 6,590 | – |
| Props read once into `folly::dynamic` | 5,016 / 5,480 | 6,223 / 6,377 | 25,008 / 25,240 |
| Same, node kept in C++, nothing returned to JS | 3,336 / 3,384 | 6,309 / 6,394 | – |
| Batch: one call per 200 rows, `Int32Array` ops, props built in C++ | – | – | 16,821 / 16,930 |

- Converting props in C++ doesn't help: `jsi::dynamicFromValue` does the same reads, and
  `RawProps` then copies the map for Android.
- Keeping nodes in C++ saves about 0.7 µs per View (the JS wrapper and its finalizer).
- Batching saves at most about 2 ms per 1,000 rows.

These are why the renderer stayed on the stock binding (docs/architecture.md §4).

Build notes for C++ that calls Fabric: the app's `CMakeLists.txt` must compile with RN's
`folly_FLAGS`, or `folly::dynamic` doesn't match libreactnative's and the first `createNode`
crashes in `YogaStylableProps`. A C++ TurboModule is reachable in bridgeless mode as
`nativeModuleProxy.<name>`, not through `__turboModuleProxy`.

## Compared with React

`benchmarks/react-emulator.json` and, for Solid, `benchmarks/m1-emulator.json` (2026-12-04, the
renderer as of 554f1c0): the same
scenarios in React (`apps/example/react-bench/index.js`), in the same native app with the same
instrumentation. Rows are memoized and keyed by id; updates replace only the changed objects.
Ordinary React, not tuned further. `pnpm bench --build --react --label react-emulator` builds it;
Gradle's `-PreactBench` switches the JS entry and Metro config and installs it as
`com.solidexample.react` next to the Solid app.

React has no commit hook here, so this compares "to scheduled". Medians in ms:

| Scenario | Solid to scheduled | React to scheduled | Solid layout | React layout | Solid total | React total |
|---|---|---|---|---|---|---|
| counter | 1.92 | 2.00 | 1 | 1 | 17.6 | 17.6 |
| deep-50-prop | 1.50 | 3.26 | 0 | 0 | 16.9 | 16.9 |
| list-create-1k | 174 | 167 | 86 | 85 | 263 | 223 |
| list-clear-1k | 18.0 | 14.5 | 0 | 0 | 41.9 | 19.2 |
| list-append-1k | 56.7 | 50.1 | 46 | 40 | 66.8 | 66.5 |
| list-remove-first-1k | 24.0 | 25.0 | 7 | 4 | 35.4 | 36.3 |
| list-swap-1k | 16.5 | 20.4 | 0 | 1 | 66.7 | 65.4 |
| list-reverse-1k | 27.4 | 28.6 | 0 | 1 | 65.0 | 64.3 |
| list-update-every-10th-1k | 26.6 | 31.0 | 9 | 8 | 35.9 | 35.6 |

- **Fabric costs the same under both.** Layout and mount match within a few ms.
- **Updates are even or favor Solid.** A prop 50 levels down takes Solid half React's time (React
  re-renders 50 components; Solid updates the leaf). Updating 100 rows favors Solid by 14%, swap
  by 19%; append favors React by 13%.
- **Creating and clearing are close**: 174 against 167 ms, 18 against 14.5. What's left is mostly
  the effect per `Text` child and disposing those effects on clear.

Not re-run since; the Solid side has changed (static styles, gestures), so rerun both before
quoting a ratio.

## Animations against Reanimated

`pnpm bench:boxes` (`apps/example/scripts/boxes.mjs`) launches the `boxes` screen with N boxes in
both release apps: `src/BoxesBench.tsx`, and the same screen with Reanimated 4.8.1
(`useSharedValue`, `useAnimatedStyle`, `withRepeat(withTiming)`) in `react-bench/index.js`. Each
box has its own looping animation, and one worklet per box maps it to a `translateX` and a
`rotate`. JS does nothing after setup. The numbers come from Android: `dumpsys gfxinfo
framestats` (polled every second over 8 s, after 3 s of warm-up) and `/proc` for CPU time.

- **anim**: Choreographer's animation callbacks, where both libraries step animations and apply
  props. Median / p90, ms.
- **ui**: the main thread's part of the frame, ms.
- **frame**: the whole frame, GPU included. On the emulator, GPU work makes it about 20 ms even
  for a still screen, so frames overlap and 60 fps holds above 16.7 ms.
- **dropped**: vsyncs with no frame.

`benchmarks/boxes-emulator.json`, 2026-12-05 (75a10fb), 60 Hz, median of 3 rounds:

| N | | fps | dropped | anim (ms) | ui (ms) | frame (ms) | UI thread CPU | process CPU |
|---|---|---|---|---|---|---|---|---|
| 50 | Solid | 60.0 | 0.2% | 2.4 / 3.4 | 2.8 | 20.0 | 14.8% | 22.5% |
| 50 | Reanimated | 60.1 | 0.0% | 2.6 / 3.8 | 2.9 | 16.9 | 16.9% | 26.2% |
| 100 | Solid | 60.0 | 0.2% | 4.0 / 5.1 | 4.5 | 22.1 | 25.9% | 35.7% |
| 100 | Reanimated | 60.1 | 0.0% | 4.6 / 5.4 | 4.9 | 22.2 | 28.2% | 38.2% |
| 200 | Solid | 60.0 | 0.2% | 6.5 / 7.3 | 6.8 | 24.5 | 39.7% | 54.1% |
| 200 | Reanimated | 60.1 | 0.0% | 7.2 / 8.3 | 7.4 | 25.1 | 43.5% | 58.2% |
| 400 | Solid | 59.5 | 1.0% | 11.3 / 13.5 | 11.8 | 29.9 | 66.7% | 88.6% |
| 400 | Reanimated | 60.0 | 0.2% | 9.4 / 13.7 | 9.7 | 27.9 | 63.9% | 85.7% |
| 800 | Solid | 52.3 | 13.1% | 17.3 / 22.2 | 29.0 | 33.6 | 92.9% | 127.6% |
| 800 | Reanimated | 46.9 | 21.9% | 18.5 / 21.2 | 31.5 | 50.1 | 92.8% | 123.6% |
| 1600 | Solid | 26.0 | 56.7% | 35.3 / 38.1 | 65.3 | 83.4 | 92.0% | 124.9% |
| 1600 | Reanimated | 22.9 | 61.8% | 38.5 / 42.4 | 74.1 | 83.5 | 93.8% | 123.9% |

- **Even up to 400 boxes, ahead from 800.** Both hold 60 fps to 400. At 800 Solid drops 13% of
  frames against 22%; at 1,600 it runs at 26 fps against 23, with the UI thread saturated in both.
  Per box, both take 22–30 µs a frame.
- **Process CPU is within 3–4 points from 400 boxes on.** Up to 200 boxes Solid uses less. JS
  thread CPU is 0% in both.

**Why every UI update is committed, not written to views** (75a10fb). The first run had Solid's
process using 13–20 points more CPU than Reanimated's from 400 boxes on (the numbers are in git,
`benchmarks/boxes-emulator.json` at 239d4e5). simpleperf at 800 boxes put about 15% of the main
thread in the backend's direct path, `synchronouslyUpdateViewOnUIThread`: a JNI map per view per
frame, plus Android's mount override copying the view's props
(`overrideBySynchronousMountPropsAtMountingAndroid`), which also fed the GC. Variants at 800 and
1,600 boxes on a quiet host:

| Variant | 800 boxes | 1,600 boxes |
|---|---|---|
| Direct writes (before) | 50 fps | 26 fps |
| Everything through one commit per flush, merged per view (chosen) | 55 fps | 29 fps |
| Direct writes with the mount override flag off | 58.5 fps | 36.5 fps |

The flag-off variant is fastest but was rejected: without the override, a later JS commit that
touches the view mounts the stale committed value over the UI thread's for one frame. The commit
path has no such gap. docs/animated.md has the details.

To profile like this: the app's manifest is `<profileable android:shell="true"/>`, and simpleperf
needs `adb root` on the emulator:

```sh
adb root
adb shell simpleperf record -p $(adb shell pidof com.solidexample) -g --duration 10 -o /data/local/tmp/perf.data
adb shell simpleperf report -i /data/local/tmp/perf.data --sort comm,dso,symbol -g caller
```

For symbols in RN's C++, `binary_cache_builder.py -lib` pointed at
`apps/example/android/app/build/intermediates/cxx/RelWithDebInfo/*/obj/x86_64`, which holds an
unstripped `libreactnative.so`.

## Lists against FlatList

`pnpm bench:list` (`apps/example/scripts/list.mjs`) launches the `listbench` screen in both
release apps: `src/ListBench.tsx` with `List` (docs/list.md), and `react-bench/index.js` with
FlatList at its defaults. Both render 10,000 rows of 1 to 3 lines, the same items and row views,
heights unknown and measured. The list mounts 1 s after the screen; the script then flings it
with `input swipe` every 700 ms for 10 s. Frames and CPU are read as for the boxes.

- **mount**: from the list's mount to the first row's `onLayout`, as each screen logs it.
- **janky**: gfxinfo's count of frames that missed their deadline.
- **ui**: the main thread's part of each frame, median / p90 / p99, ms.

`benchmarks/list-emulator.json`, 2026-12-05 (f0394c2), median of 3 rounds:

| | mount | frames | janky | ui (ms) | UI thread CPU | JS thread CPU | process CPU |
|---|---|---|---|---|---|---|---|
| Solid `List` | 39 ms | 650 | 0.3% | 0.9 / 7.5 / 12.8 | 10.2% | 6.4% | 26.9% |
| FlatList | 43 ms | 651 | 0.2% | 1.7 / 5.8 / 7.7 | 14.2% | 25.4% | 49.6% |

- **Both scroll smoothly**, at 60 fps through the flings.
- **List uses about half the CPU.** Its JS thread does a quarter of FlatList's work: a recycled row
  only updates the props that read its item. FlatList also keeps 10 screens rendered on each side
  (`windowSize` 21), against one for `List`.
- **List has a longer tail on the main thread**: p99 12.8 ms against 7.7, when the window moves
  and one commit mounts several rebound rows. Neither missed frames for it.
- **Blank areas aren't measured.** None showed in screenshots taken mid-fling.

## Not covered yet

- Startup is only the first mount; no app-level time to interactive.
- JS memory and GC aren't recorded.
- No per-frame tracing of the UI thread: `mount` is one number. RN only emits its trace sections
  when built with tracing enabled.
- No physical device and no iOS.
