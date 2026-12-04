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
file (the JSON records its parent, `ea1d73b`), RN 0.88.1, AVD `vox_pixel`
(`sdk_gphone64_x86_64`, Android 16, x86_64) on an Intel Core Ultra X7 358H host. The emulator
isn't a phone: x86_64 instead of arm64, and host load leaks in. Its absolute times don't
predict a device; comparing M1 and M2 on the same AVD is what it's for.

Medians in ms (p95 in the JSON):

| Scenario | js | flush | build | fabric commit | layout | diff | mount | total | created | cloned | layout nodes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| counter | 1.90 | 0.51 | 0.14 | 1.24 | 1 | 0 | 1.17 | 17.6 | 0 | 4 | 4 |
| deep-50-prop | 1.42 | 0.46 | 0.80 | 0.17 | 0 | 0 | 0.46 | 16.8 | 0 | 52 | 0 |
| list-create-1k | 255 | 143 | 22.5 | 87.4 | 84 | 2 | 62.4 | 346 | 5000 | 2 | 3003 |
| list-clear-1k | 25.8 | 21.2 | 0.04 | 4.49 | 0 | 3 | 4.25 | 37.0 | 0 | 2 | 3 |
| list-append-1k | 55.1 | 1.95 | 5.70 | 47.5 | 44 | 3 | 0.51 | 66.7 | 5 | 2 | 1026 |
| list-remove-first-1k | 22.7 | 1.43 | 6.71 | 14.5 | 7 | 4 | 3.44 | 36.4 | 0 | 2 | 1018 |
| list-swap-1k | 13.2 | 1.49 | 3.81 | 7.91 | 0 | 6 | 32.9 | 65.9 | 0 | 2 | 0 |
| list-reverse-1k | 22.9 | 12.9 | 2.76 | 7.31 | 0 | 5 | 33.6 | 66.5 | 0 | 2 | 0 |
| list-update-every-10th-1k | 29.4 | 11.2 | 4.60 | 13.7 | 9 | 5 | 2.80 | 35.7 | 0 | 302 | 1203 |

Startup, process start to first mount: 82 ms median (process → bundle 51, bundle → first
commit 15, first commit → mounted 22). In two of four runs of ten cold starts, one took about
0.9 s, all of it between the first commit and its mount; the other two runs had none.

What stands out:

- **One commit and one mount per step, in every scenario.** §9.2 holds for single-task updates.
- **Creating 1,000 rows spends more time in Solid's flush (143 ms) than in Fabric (87 ms),
  and most of the flush comes from how our core components use Solid.** The create makes
  15,000 host-op calls (3,000 `createElement`, 2,000 `createTextNode`, 3,000 `setProperty`,
  5,000 `insertNode`, 2,000 `getFirstChild`), each constant-time: every row is appended without
  an anchor, so nothing searches a children array. Replaying that recorded call sequence on
  the device, without Solid, takes 20.6 ms median (15–30): our host ops are at most ~14% of the
  flush.

  The rest is reactive bookkeeping. V8's call counts (Node, Solid's production builds) show
  each row making about 1,400 function calls inside `@solidjs/signals`, against 74 in our
  host ops and build and 47 in the universal renderer. Those calls set up 11 owners and 10
  computations per row: `View` and `Text` are components that `spread` all their props (one
  effect each, even when every prop is static), each `Text` wraps its children in a
  `TextAncestor` context provider, and each `insert` adds an effect. Hermes interprets
  bytecode and doesn't inline, so call count is roughly cost: ~1,400 calls × ~90 ns ≈ 125 µs
  per row. V8 runs the same code about 10× faster.

  Rows written as host elements instead (`createElement` and a one-off `setProp` for static
  styles, an effect only for the dynamic label, which is what Solid's compiler emits for
  intrinsic elements) make 131 signals calls per row: 2 owners and 1 computation. On the
  device that cuts the flush for 1,000 rows from 143 ms to 28 ms, and the clear from 21 to
  9 ms. So our component layer, not Solid, is most of the cost; see "Compared with React".
  Hermes has no JS sampling profiler in this release build (`HermesInternal` doesn't expose
  one), so the device split comes from the replay and from that experiment.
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

## Compared with React

`benchmarks/react-emulator.json`: the same scenarios written in React
(`apps/example/react-bench/index.js`), in the same native app with the same instrumentation,
on the same AVD, in the same session as the M1 baseline above. Rows are memoized and keyed by
id, and updates replace only the objects that changed. That's ordinary React, not tuned
further. Build and run it with `pnpm bench --build --react --label react-emulator`. Gradle's
`-PreactBench` switches the JS entry and Metro config and installs it as
`com.solidexample.react`, next to the Solid app.

React has no commit hook here, so the comparison uses "to scheduled": from the write until
native schedules the mount. That covers all JS work, Fabric's commit included. Medians in ms:

| Scenario | Solid to scheduled | React to scheduled | Solid layout | React layout | Solid total | React total |
|---|---|---|---|---|---|---|
| counter | 1.96 | 2.00 | 1 | 1 | 17.6 | 17.6 |
| deep-50-prop | 1.50 | 3.26 | 0 | 0 | 16.8 | 16.9 |
| list-create-1k | 258 | 167 | 84 | 85 | 346 | 223 |
| list-clear-1k | 26.2 | 14.5 | 0 | 0 | 37.0 | 19.2 |
| list-append-1k | 55.1 | 50.1 | 44 | 40 | 66.7 | 66.5 |
| list-remove-first-1k | 24.1 | 25.0 | 7 | 4 | 36.4 | 36.3 |
| list-swap-1k | 16.8 | 20.4 | 0 | 1 | 65.9 | 65.4 |
| list-reverse-1k | 26.5 | 28.6 | 0 | 1 | 66.5 | 64.2 |
| list-update-every-10th-1k | 29.5 | 31.0 | 9 | 8 | 35.7 | 35.6 |

- **Fabric costs the same under both.** Layout and mount match within a few ms. React's
  append spends 40 ms in layout too: the re-measuring of every row's text is Fabric's, and
  any renderer pays it.
- **Updates are even or favor Solid.** A prop 50 levels down takes Solid half React's time
  (React re-renders the 50 components; Solid updates the leaf). Swap and reverse favor Solid
  by 18% and 7%, append favors React by 9%, and removing and updating 100 rows are within 5%.
- **Creating and clearing favor React, because of our core components.** React creates 1,000
  rows in 167 ms to Solid's 258 and clears them in 14.5 to 26. With rows as host elements
  (above), Solid's create is 167 ms and its clear 16, level with React. The cost is the
  computations `View`/`Text` set up per element, which is ours to cut: set static props once
  instead of through an effect, and find the nested-text case without a context provider
  per `Text`.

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
