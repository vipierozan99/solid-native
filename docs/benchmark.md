# Benchmark

A baseline for M1 (Strategy A: JS mirror, stock Fabric binding), so M2's C++ binding can be
compared against it (architecture §13). The results are in `benchmarks/`. Compare runs with the
same label only: same AVD, same host and same build type.

## Running it

With an emulator or device connected (`adb devices`):

```bash
JAVA_HOME=/path/to/jdk-17 pnpm bench --build --label m1-emulator
```

- `--build` builds and installs the release APK. Without it the script uses whatever is
  installed and warns if that's a debug build. Debug numbers are not comparable: in one debug
  run, `counter`'s JS time was 4.05 ms against 1.98 ms in release.
  The app's build file makes the bundle task watch `packages/*/src` too; before that, a
  change only in a workspace package left Gradle's bundle up to date and the APK stale.
- `--label` names the output file, `benchmarks/<label>.json`.
- `--startup N` sets how many cold starts to time (default 10, 0 skips them).
- `--scenario NAME` runs one scenario.
- `--react` measures the React version of the bench instead (see "Compared with React").

A full run takes about 3 minutes plus the build. It leaves `log.tag.SolidMount` set to DEBUG on
the device, which turns on commit logging (docs/device-bringup.md, step 5). To turn it off:
`adb shell setprop log.tag.SolidMount INFO`.

## How it measures

The app's `bench` screen (`apps/example/src/Bench.tsx`) runs each scenario: it mounts the
scenario's view, then runs 5 warm-up steps and 30 measured ones. A step is one batch of signal
writes in its own timer task. Steps are spaced 150 ms apart (600 ms for creating 1,000 rows),
so a step's mount finishes before the next one starts. Scenarios only use components and
signals, never the binding.

Three sources supply the timestamps, all on the device's monotonic clock in ms:

- the bench itself: `t0`, just before the step's writes
- the renderer's `observeCommits`: `start`, `built` and `end` of each commit
  (`packages/renderer/src/host.ts`)
- the native `MountLogger` (`apps/example/android/.../MountLogger.kt`): `schedule` when a commit
  produces a mount transaction, and `mount start/end` when the UI thread runs it

The host script (`apps/example/scripts/bench.mjs`) matches them up per step:

| Metric | From → to | What it is |
|---|---|---|
| flush | `t0` → commit `start` | Solid's reactive flush. Includes our host ops (creating and updating JS mirror nodes), which run inside it. |
| build | `start` → `built` | Building the ShadowNode tree: `createNode`/`clone*` over JSI for dirty paths. |
| fabric commit | `built` → `end` | `completeRoot`: Fabric's commit, Yoga layout (including text measurement) and diff, synchronous on the JS thread. |
| layout, diff | Fabric's telemetry | The layout and diff parts of the Fabric commit, from RN's `ReactMarker` Fabric markers, in whole ms. |
| js | `t0` → `end` | Total time on the JS thread. |
| to scheduled | `t0` → last `schedule` | The write until native schedules the mount. Needs no commit hook, so it's the JS-side number that compares renderers. Within ~0.5 ms of js for Solid. |
| mount wait | `end` → mount start | Waiting for the UI thread, which mounts on the next frame. |
| mount | mount start → end | The UI thread applying the mount items to Android views (summed if a step mounts more than once). |
| total | `t0` → last mount end | The write until it's on screen (before the frame is drawn). |

It also records, per step, the number of commits, schedules, mounts and the ShadowNodes created
and cloned. Each should be the same in every run. "Layout nodes" is Fabric's count of nodes
affected by the layout pass (`FABRIC_LAYOUT_AFFECTED_NODES`). Startup is timed over cold launches of the
demo app: process start → bundle start (`__BUNDLE_START_TIME__`) → first commit → first mount.

Results report the median, p95 and min of the 30 runs. On the emulator, two back-to-back runs
had medians within 3% of each other in every scenario. The exception was `list-reverse-1k`,
whose Fabric commit was 7.5 ms in one run and 4.6 ms in the other. Treat differences under
about 5% as noise.

### For M2

M2 has to call `observeCommits` with the same meaning: `start` when it starts turning Solid's
changes into a native commit, `built` when it hands the tree to Fabric's commit, `end` when that
returns. If M2 has no separate build phase, `built` equals `start`. Then this screen and script
work unchanged, and `--label m2-emulator` gives a result to compare.

## M1 baseline: emulator

`benchmarks/m1-emulator.json`: release build of the code in the commit that last updated this
file (the JSON records its parent, `73dc210`), RN 0.88.1, AVD `vox_pixel`
(`sdk_gphone64_x86_64`, Android 16, x86_64) on an Intel Core Ultra X7 358H host. The emulator
isn't a phone: x86_64 instead of arm64, and host load leaks in. Its absolute times don't
predict a device; comparing M1 and M2 on the same AVD is what it's for.

Medians in ms (p95 in the JSON):

| Scenario | js | flush | build | fabric commit | layout | diff | mount | total | created | cloned | layout nodes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| counter | 1.84 | 0.42 | 0.16 | 1.23 | 1 | 0 | 1.24 | 17.6 | 0 | 4 | 4 |
| deep-50-prop | 1.39 | 0.42 | 0.78 | 0.16 | 0 | 0 | 0.46 | 16.9 | 0 | 52 | 0 |
| list-create-1k | 170 | 57.1 | 24.9 | 89.5 | 86 | 1 | 65.5 | 263 | 5000 | 2 | 3003 |
| list-clear-1k | 17.5 | 12.2 | 0.06 | 5.30 | 0 | 2 | 9.00 | 41.9 | 0 | 2 | 3 |
| list-append-1k | 56.5 | 1.49 | 5.62 | 49.2 | 46 | 3 | 0.57 | 66.8 | 5 | 2 | 1026 |
| list-remove-first-1k | 22.5 | 1.53 | 6.75 | 14.6 | 7 | 4 | 2.31 | 35.4 | 0 | 2 | 1018 |
| list-swap-1k | 13.0 | 1.27 | 3.92 | 7.67 | 0 | 5 | 33.9 | 66.7 | 0 | 2 | 0 |
| list-reverse-1k | 23.8 | 13.3 | 2.60 | 7.54 | 0 | 6 | 32.2 | 65.0 | 0 | 2 | 0 |
| list-update-every-10th-1k | 26.5 | 4.67 | 7.59 | 14.2 | 9 | 5 | 3.13 | 35.9 | 0 | 302 | 1203 |

Startup, process start to first mount: 84 ms median (process → bundle 49, bundle → first
commit 13, first commit → mounted 25). In three of five runs of ten cold starts, one took about
0.9 s, all of it between the first commit and its mount; the other two runs had none.

What stands out:

- **One commit and one mount per step, in every scenario.** §9.2 holds for single-task updates.
- **Creating 1,000 rows spent most of its time in our core components, until they stopped
  setting up reactive nodes for static props.** The create makes 15,000 host-op calls (3,000
  `createElement`, 2,000 `createTextNode`, 3,000 `setProperty`, 5,000 `insertNode`, 2,000
  `getFirstChild`), each constant-time: every row is appended without an anchor, so nothing
  searches a children array. Replaying that recorded call sequence on the device, without
  Solid, takes 20.6 ms median (15–30).

  The rest of the flush is reactive bookkeeping. At first, `View` and `Text` passed all
  their props to the renderer's `spread`, which sets up an effect even when every prop is
  static; each `Text` also wrapped its children in a `TextAncestor` context provider, and
  each `insert` added an effect. That flush took 143 ms for 1,000 rows. Rows
  written as host elements instead (`createElement`, a one-off `setProp` for static styles,
  an effect only for the dynamic label, which is what Solid's compiler emits for intrinsic
  elements) took 28 ms.

  Now `View` and `Text` read their props' descriptors: data properties (what compiled JSX
  passes for static values) are set once, getters share one effect, and children get an
  `insert`. Merged or proxied props (`{...rest}`) still go through `spread`. Whether a `Text`
  is nested is decided by `insertNode` from its parent, not by context. The flush fell from
  143 ms to 57, the clear's from 21 to 12, and the update of 100 rows' from 11 to 4.7. In
  Node (Solid's production builds) the calls per row went from 455 to 346 and the time
  from 15.6 to 8.4 ms per 1,000 rows. The remaining gap to the host-element rows is mostly
  one effect per `Text` child, which a component can't avoid: compiled JSX passes
  `{row.id}` as a getter, whether or not it can change. Hermes interprets bytecode and
  doesn't inline, so call count is roughly cost. It has no JS sampling profiler in this
  release build (`HermesInternal` doesn't expose one), so the device split comes from the
  replay and these experiments.
- **Inserting a row re-measures the text of every row in the list.** Appending one row to
  1,000 spends 44 ms in Yoga layout; removing one spends 7. A simpleperf profile of the JS
  thread during appends put 70% of its time in `ParagraphShadowNode::measureContent`, which
  calls Java's `TextLayoutManager.measureText` over JNI. Experiments with throwaway variants
  of the scenario (400 rows unless noted):

  | Case | Layout (ms) |
  |---|---|
  | append | 34 |
  | prepend | 34 |
  | remove last | 6 |
  | append, texts with fixed width and height (never measured) | 5 |
  | append to ~50 / ~137 / 1,000 rows | 3 / 16 / ~45 |

  So the cost is linear in the list's length, and it's all re-measurement. It isn't RN's
  1,024-entry text measurement cache overflowing: lists with fewer texts than that pay it too.
  JS clones the same 2 nodes for an insert as for a removal, so the work is in Fabric and
  Yoga, not in our renderer, and M2 will pay it too. React pays it as well: 40 ms of layout
  for the same append (see "Compared with React"). Why an insert changes the constraints
  that sibling texts are measured with is still open; Yoga's measurement caching is the place
  to look. Recycling lists (M5) bound it by keeping lists short.
- **Build cost is per dirty path, as designed.** A change 50 levels deep clones 52 nodes in
  0.8 ms. Updating 100 rows clones 302.
- **Most of a small update's total is waiting for the frame.** `counter` is on screen 17.7 ms
  after the write, but only 2 ms of that is JS.

## JSI call costs

What one call into Fabric's binding (`nativeFabricUIManager`) costs, to size M2's binding.
`apps/example/src/JsiBench.tsx` times each operation 2,000 times per round, median of 15
rounds. Its nodes are never committed. Run it on the release build:

```bash
adb shell am start -n com.solidexample/com.solidexample.MainActivity --es screen jsi
adb logcat -v raw -s ReactNativeJS:I | grep SolidJsi
```

Same AVD as above, ns per operation:

| Operation | ns |
|---|---|
| JS function call | 4 |
| Read a number from the binding (`unstable_DefaultEventPriority`) | 70 |
| Read a method from the binding (`appendChild`, not called) | 246 |
| Call a trivial binding method, read once (`unstable_getCurrentEventPriority`) | 14 |
| Same, read on every call | 225 |
| `createNode` RCTView, no props | 3,122 |
| `createNode` RCTView, 2 style props | 3,821 |
| `createNode` RCTText, 2 style props | 6,178 |
| `createNode` RCTRawText | 1,511 |
| `appendChild` | 292 |
| `cloneNodeWithNewProps`, 1 prop | 3,323 |
| Encode one op into an `Int32Array` plus a props slot (a command buffer's JS side) | 71 |
| One benchmark row (5 `createNode`, 5 `appendChild`), methods read once | 17,452 |
| Same, methods read on every call | 21,307 |

A simpleperf profile of the JS thread during the run (recipe under "Not covered yet") puts
55% of its samples in `UIManager::createNode`. About three quarters of that is Fabric parsing
props (`ConcreteComponentDescriptor::cloneProps`): `RawPropsParser` looks up every prop the
component knows, which is why a View with no props still costs 3 µs. Over a quarter of that
parsing (12% of samples) converts the JS props object to `folly::dynamic`, which Android
keeps for its mounting layer (`RN_SERIALIZABLE_STATE`, always on there). Creating the
family, state and ShadowNode is about 9% of samples. Wrapping ShadowNodes for JS and back is about 5% of samples. Finalizing collected
ShadowNode wrappers is another 16% (the run makes garbage nodes on purpose).

What this means:

- **Crossing into C++ is cheap; Fabric's node construction is not.** A JSI call costs 14 ns,
  so the 10,000 calls that build 1,000 rows cost about 0.14 ms in crossings. A command
  buffer would save that and spend 71 ns per op encoding instead. It isn't worth building
  for call overhead. The 17.5 µs a row costs is Fabric's `createNode`, and any renderer
  that goes through `UIManager` pays it. React does: its create matches ours in Fabric time.
- **Reading a binding method costs 16 times as much as calling it.** `UIManagerBinding::get`
  compares the name against each method's and creates a new host function every time.
  `getFabric()` now reads the methods once per installed binding. Creating 1,000 rows
  spent 24.9 ms in the build phase before and 22.7 after (two runs each).
- **M2's case is correctness, not create speed.** Of the 22.7 ms build, about 17.5 is
  Fabric's own node construction. M2 can remove the JS mirror walk (the other ~5 ms) and
  the wrapper round trips, but not the props parsing. Its reasons stay the ones in the
  architecture doc: one commit per task, synchronous flushes for discrete events and layout
  reads. Batching only matters if it lets M2 skip `createNode`'s JS-facing work, such as
  passing props as `folly::dynamic` built in C++ rather than from a JS object. The next
  section measures that: it doesn't.

### Props from C++

The example app now builds RN's default app C++ plus a benchmark-only module,
`apps/example/android/app/src/main/jni/SolidBench.cpp`. It calls `UIManager::createNode`
directly, the way M2's binding would, in four ways. The JSI screen runs them after the cases
above (`cpp-*` lines). Two runs, medians in ns, with the stock binding for comparison:

| Variant | View, 2 style props | Text, 2 style props | One row |
|---|---|---|---|
| Stock binding, methods read once | 3,809 / 3,948 | 6,184 / 6,512 | 17,124 / 17,020 |
| Copy of the stock binding in our module (control) | 4,130 / 4,067 | 6,448 / 6,590 | – |
| Props read once into `folly::dynamic` | 5,016 / 5,480 | 6,223 / 6,377 | 25,008 / 25,240 |
| Same, node kept in C++, nothing returned to JS | 3,336 / 3,384 | 6,309 / 6,394 | – |
| Batch: one call per 200 rows, encoded in an `Int32Array`, props built in C++ | – | – | 16,821 / 16,930 |

The control matches the stock binding, so the module adds no overhead of its own.

- **Converting props to `folly::dynamic` in C++ doesn't help.** Fabric reads a JS props
  object twice (once to parse, once for Android's copy), but `jsi::dynamicFromValue` does
  the same reads, and `RawProps` in dynamic mode then copies the map for Android. The work
  moves; it doesn't shrink. Per row it's slower, and its spread between runs is wide.
- **Keeping nodes in C++ saves about 0.7 µs per View.** That's wrapping the ShadowNode for JS
  and finalizing the wrapper later. For Text the difference is within noise.
- **Batching saves little: the median row costs the same, the best rounds 2 µs less.** That's
  at most 2 ms per 1,000 rows (minimums 13.6–14.0 µs against 15.6–15.9), and it brings an
  op encoding, a string table and per-batch handle arrays.

So M2 doesn't need a command buffer. Per-call JSI functions with nodes held in C++ handles
get the measurable part of the saving (no wrapper per node). The rest of `createNode` is
Fabric's props parsing, which every renderer pays.

M2's first step moves the commit to the end of the task (device-bringup.md, step 5). On the
benchmark that changes nothing measurable: every scenario already committed once per step,
and three runs of `list-create-1k` gave 187, 167 and 183 ms to scheduled, within the
emulator's spread for M1 (166–183).

Two build details for M2's own C++. First, the app's `CMakeLists.txt` has to compile with
RN's `folly_FLAGS`. Without them, our `folly::dynamic` doesn't match libreactnative's, and
the first `createNode` crashes in `YogaStylableProps`. Second, a C++ TurboModule is reachable
in bridgeless mode as `nativeModuleProxy.<name>`, not through `__turboModuleProxy`.

## Compared with React

`benchmarks/react-emulator.json`: the same scenarios written in React
(`apps/example/react-bench/index.js`), in the same native app with the same instrumentation,
on the same AVD, on the same day as the M1 baseline above. Rows are memoized and keyed by
id, and updates replace only the objects that changed. That's ordinary React, not tuned
further. Build and run it with `pnpm bench --build --react --label react-emulator`. Gradle's
`-PreactBench` switches the JS entry and Metro config and installs it as
`com.solidexample.react`, next to the Solid app.

React has no commit hook here, so the comparison uses "to scheduled": from the write until
native schedules the mount. That covers all JS work, Fabric's commit included. Medians in ms:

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

- **Fabric costs the same under both.** Layout and mount match within a few ms. React's
  append spends 40 ms in layout too: the re-measuring of every row's text is Fabric's, and
  any renderer pays it.
- **Updates are even or favor Solid.** A prop 50 levels down takes Solid half React's time
  (React re-renders the 50 components; Solid updates the leaf). Updating 100 rows favors
  Solid by 14%, swap by 19% and reverse by 4%; append favors React by 13%, and removing is
  within 5%.
- **Creating and clearing are now close.** React creates 1,000 rows in 167 ms to Solid's 174
  (258 before the core component change) and clears them in 14.5 to 18 (26 before). Solid's
  create totals are further apart (263 to 223) because its mount varied more in this run
  (p95 122 ms). What's left is mostly the effect per `Text` child (see the M1 findings) and
  disposing those effects on clear. M2 removes part of the build phase (25 ms on create),
  which would put the create ahead of React's.

## Not covered yet

- Startup is only the demo app's first mount. There's no app-level time to interactive.
- JS memory and GC aren't recorded.
- No per-frame tracing of the UI thread: `mount` is one number. RN only emits its trace
  sections when built with tracing enabled. For the JS thread, simpleperf works on a userdebug
  emulator image: `adb root`, push the NDK's `simpleperf` and `simpleperf record -t <mqt_v_js
  tid> --call-graph dwarf`, then symbolize with `binary_cache_builder.py -lib` pointed at
  `apps/example/android/app/build/intermediates/cxx/RelWithDebInfo/*/obj/x86_64`, which holds
  an unstripped `libreactnative.so`.
- No physical device and no iOS.

## Animations against Reanimated

`pnpm bench:boxes` (`apps/example/scripts/boxes.mjs`) launches the `boxes` screen with N boxes
in both release apps: `src/BoxesBench.tsx` in the Solid app, and the same screen with
Reanimated 4.8.1 (`useSharedValue`, `useAnimatedStyle`, `withRepeat(withTiming)`) in
`react-bench/index.js`, installed as `com.solidexample.react`. Each box has its own looping
animation, and one worklet per box maps it to a `translateX` and a `rotate`. JS does nothing
after setup. The numbers come from Android, not from either library: `dumpsys gfxinfo
framestats` for each frame (polled every second over 8 s, after 3 s of warm-up) and `/proc` for
the threads' CPU time.

- **anim**: Choreographer's animation callbacks (`AnimationStart` → `PerformTraversalsStart`),
  where both libraries step their animations and apply the props. Median / p90, ms.
- **ui**: the main thread's part of the frame (`IntendedVsync` → `SyncQueued`), ms.
- **frame**: the whole frame, GPU included. On the emulator, GPU work makes it about 20 ms even
  for a still screen, so frames overlap and 60 fps holds while it is over 16.7 ms.
- **dropped**: vsyncs in the window with no frame.

Emulator (`benchmarks/boxes-emulator.json`, 60 Hz, median of 3 rounds, with the commit-only
applier described below):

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

- **Parity up to 400 boxes, ahead from 800.** Both hold 60 fps up to 400 boxes. At 800
  Solid drops 13% of frames against 22%, and at 1,600 it runs at 26 fps against 23. There
  the UI thread is saturated in both. The animations' time per frame is within the
  run-to-run spread: Solid is 0.2–0.6 ms lower up to 200 boxes and about 2 ms higher at 400,
  where one Reanimated round was unusually fast. Per box, both take 22–30 µs a frame on the
  emulator's UI thread.
- **Process CPU is within 3–4 points from 400 boxes on**, down from 13–20 points before the
  change below. Up to 200 boxes Solid uses less.
- JS thread CPU is 0% in both, as it should be.

### The extra CPU, and the fix

The first run of this benchmark had Solid's process using 13–20 points more CPU than
Reanimated's from 400 boxes on: about 102% against 89% at 400, and 142% against 125% at 800.
Per-thread `top` showed it in the Java heap: GC (`HeapTaskDaemon`) and `HybridData Destructor`,
which frees fbjni objects. The previous run's numbers are in git history
(`benchmarks/boxes-emulator.json` at 239d4e5).

simpleperf on the release build at 800 boxes pinned it down. The app's manifest is marked
`<profileable android:shell="true"/>`, and simpleperf needs `adb root` on the emulator, where
the `cpu-clock` event is otherwise refused:

```sh
adb root
adb shell simpleperf record -p $(adb shell pidof com.solidexample) -g --duration 10 -o /data/local/tmp/perf.data
adb shell simpleperf report -i /data/local/tmp/perf.data --sort comm,dso,symbol -g caller
```

The applier wrote non-layout props through RN AnimationBackend's direct path,
`synchronouslyUpdateViewOnUIThread`. That path builds a JNI `ReadableNativeMap` for every view
on every frame. On Android it also records each write as a mount override
(`overrideBySynchronousMountPropsAtMountingAndroid`, on by default), which copies the view's
props map. Together these took about 15% of the main thread's samples, and they fed the GC.

Reanimated takes the other path by default: every frame's props go into one shadow-tree commit
(its `ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS` flag is off). The applier now does the same. It
merges each frame's updates per view and hands them to the backend as one commit, mounted
synchronously in the same frame. Three variants were measured at 800 and 1,600 boxes on a quiet
host:

| Variant | 800 boxes | 1,600 boxes |
|---|---|---|
| Direct writes (before) | 50 fps | 26 fps |
| Everything through the commit, merged per view (now) | 55 fps | 29 fps |
| Direct writes with the mount override flag off | 58.5 fps | 36.5 fps |

The flag-off variant is the fastest, but it was rejected. With the flag off, a later JS commit
that touches the view mounts the stale committed value over the UI thread's, for one frame. The
commit path has no such gap. The same-frame check (`--es screen frame`) still shows 0
mismatches in its three modes. docs/animated.md has the details.

## Lists against FlatList

`pnpm bench:list` (`apps/example/scripts/list.mjs`) launches the `listbench` screen in both
release apps:
- the Solid app: `src/ListBench.tsx`, with `List` (docs/list.md);
- the React app: `react-bench/index.js`, with FlatList at its defaults.

Both render 10,000 rows of 1 to 3 lines each, the same items and the same row views, with
heights unknown and measured. The list mounts 1 s after the screen, once startup is over. The
script then flings it down with `input swipe` every 700 ms for 10 s. The frame and CPU
readings are the ones the boxes benchmark uses (`scripts/frames.mjs`).

- **mount**: from the list's mount to the first row's `onLayout`, as each screen logs it.
- **janky**: gfxinfo's own count of frames that missed their deadline.
- **ui**: the main thread's part of each frame, median / p90 / p99, in ms.

Emulator (`benchmarks/list-emulator.json`, median of 3 rounds):

| | mount | frames | janky | ui (ms) | UI thread CPU | JS thread CPU | process CPU |
|---|---|---|---|---|---|---|---|
| Solid `List` | 39 ms | 650 | 0.3% | 0.9 / 7.5 / 12.8 | 10.2% | 6.4% | 26.9% |
| FlatList | 43 ms | 651 | 0.2% | 1.7 / 5.8 / 7.7 | 14.2% | 25.4% | 49.6% |

- **Both scroll smoothly.** Each holds 60 fps through the flings, with almost no janky frames.
- **List uses about half the CPU.** Its JS thread does a quarter of FlatList's work: a
  recycled row only updates the props that read its item, while FlatList renders new row
  elements and React diffs them. FlatList also keeps 10 screens rendered on each side
  (`windowSize` 21), against one for `List`.
- **List's frames have a longer tail on the main thread**: p99 of 12.8 ms against 7.7. When
  the window moves, the commit mounts several rebound rows at once. Neither list missed
  frames for it on the emulator.
- **Mount** is the same, within the spread between rounds.
- **The `frame` figure** (not in the table) was 19–20 ms for Solid and 17 ms for FlatList in
  most rounds. On the emulator that figure moves between those two values from run to run
  (see the boxes runs above), so it isn't compared here.
- **Blank areas aren't measured.** FlatList's large window makes them rare. Over-fast flings
  past `List`'s smaller window could show blank space for a frame. None appeared in
  screenshots taken mid-fling.

A first version of the benchmark timed the mount from app launch. That figure was mostly the
activity's first frame, since Fabric delivers layout events on the UI thread's frame tick, so
it compared the apps' startup rather than the lists.

## Mount cost of gestures

Moving the built-ins onto RNGH (docs/gestures.md) adds a gesture root view and its gesture
host to every surface, and a detector to every `Pressable`. Release builds on the emulator,
8 startups, 30 runs a scenario (`benchmarks/gestures-before-emulator.json`, the JS of commit
6a15b11, before gestures; `benchmarks/gestures-host-emulator.json`, after). `pressables-*`
mounts and clears 200 `Pressable`s, each with a label.

| median, ms | before js | after js | before flush | after flush |
|---|---|---|---|---|
| list-create-1k | 186 | 172 | 79 | 63 |
| list-clear-1k | 17 | 17 | 12 | 12 |
| list-update-every-10th-1k | 19.6 | 20.1 | 3.6 | 3.6 |
| pressables-create-200 | 62.5 | 65 | 39 | 51 |
| startup total | ~101 | ~103 | | |

- **Text costs nothing.** A text that doesn't press is its node, as before. The first version
  of the move wrapped every text that had dynamic children in a context provider (for spans
  that press), which made list-create-1k 314 ms and list-update-every-10th 30 ms. A pressable
  text now attaches its tap to the window's gesture host instead (docs/gestures.md,
  decision 7).
- **A `Pressable` cost one more host node**, its detector (800 nodes for 200 pressables
  against 600). Its tap now attaches to its view as a virtual child of the gesture host, as
  text's does (`benchmarks/gestures-virtual-press-emulator.json`): 600 nodes, and
  pressables-create-200 at 55–66 ms js and 75–81 ms total over two runs, against 65 and 100
  with the detector. The emulator's spread between runs is about 10 ms on these.
- **Startup** is within noise.

## Styles

docs/styling.md, steps 8 and 9. Three scenarios render the same 1,000 rows as
`list-create-clear` (a row view and two texts): `sheet-create-clear` with their styles from a
module-level `StyleSheet.create` instead of inline literals, and `color-create-clear` with four
colors a row on top. Flush (JS from the write to Fabric's commit), median of 30, release build
on the emulator, three alternating runs a column on one build:

| create 1,000 rows, flush ms | inline | sheet | sheet + colors |
|---|---|---|---|
| before the Babel plugin and the color cache | 80, 64, 77 | 86, 87, 97 | 83, 86, 74 (vs sheet 62, 61, 81 that build) |
| after | 80, 74, 81 | 66, 62, 62 | 72, 65, 63 (vs sheet 62, 79, 60) |

- A hoisted style was a getter, so one effect per element: about 16 ms per 1,000 rows to
  create, 2.5 ms to clear. The preset's `static-styles.cjs` makes it a plain value; sheets now
  cost no more than inline literals (a little less: no object per mount).
- Colors were parsed on every mount, about 2.5 µs each on Hermes. `processColor`'s cache of
  the last 512 strings made the colored rows cost what the plain ones do.
- Run to run, the same scenario on the same build varies by about ±15% here
  (`list-create-1k` flush: 62, 74, 77 ms), hence alternating runs rather than one each.

`benchmarks/styling-before-emulator.json` is the full benchmark before this work (commit
1461772); `benchmarks/styling-after-emulator.json` after, with the new scenarios.

`card-opacity` changes one key (`opacity`) on 200 views whose style is a big sheet style with
converted keys (`boxShadow`, `filter`, a transform string): `[cards.card, { opacity: o() }]`.
Skipping unchanged keys before converting them halved it, 41–44 ms total to 19.6–20.7
(docs/styling.md, "After the plan"; `benchmarks/card-opacity-*-emulator.json`).
