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
| mount wait | `end` → mount start | Waiting for the UI thread, which mounts on the next frame. |
| mount | mount start → end | The UI thread applying the mount items to Android views. |
| total | `t0` → mount end | The write until it's on screen (before the frame is drawn). |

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
file (the JSON records its parent, `f1e980f`), RN 0.88.1, AVD `vox_pixel`
(`sdk_gphone64_x86_64`, Android 16, x86_64) on an Intel Core Ultra X7 358H host. The emulator
isn't a phone: x86_64 instead of arm64, and host load leaks in. Its absolute times don't
predict a device; comparing M1 and M2 on the same AVD is what it's for.

Medians in ms (p95 in the JSON):

| Scenario | js | flush | build | fabric commit | layout | diff | mount | total | created | cloned | layout nodes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| counter | 1.95 | 0.51 | 0.16 | 1.25 | 1 | 0 | 1.24 | 17.7 | 0 | 4 | 4 |
| deep-50-prop | 1.42 | 0.46 | 0.78 | 0.16 | 0 | 0 | 0.45 | 16.9 | 0 | 52 | 0 |
| list-create-1k | 253 | 145 | 22.5 | 86.7 | 84 | 1 | 61.6 | 338 | 5000 | 2 | 3003 |
| list-clear-1k | 24.3 | 19.9 | 0.04 | 4.54 | 0 | 2 | 4.64 | 37.5 | 0 | 2 | 3 |
| list-append-1k | 54.7 | 1.94 | 4.53 | 47.3 | 44 | 3 | 0.59 | 66.7 | 5 | 2 | 1026 |
| list-remove-first-1k | 22.5 | 1.40 | 6.70 | 14.4 | 7 | 4 | 2.07 | 35.1 | 0 | 2 | 1018 |
| list-swap-1k | 12.9 | 1.46 | 3.75 | 7.75 | 0 | 6 | 32.8 | 65.7 | 0 | 2 | 0 |
| list-reverse-1k | 20.4 | 12.5 | 2.49 | 7.39 | 0 | 5 | 33.8 | 66.6 | 0 | 2 | 0 |
| list-update-every-10th-1k | 29.6 | 11.1 | 4.48 | 14.0 | 9 | 5 | 1.81 | 35.0 | 0 | 302 | 1203 |

Startup, process start to first mount: 84 ms median (process → bundle 49, bundle → first
commit 14, first commit → mounted 19). In two of three runs of ten cold starts, one took about
0.9 s, all of it between the first commit and its mount; the third run had none.

What stands out:

- **One commit and one mount per step, in every scenario.** §9.2 holds for single-task updates.
- **Creating 1,000 rows spends more time in Solid's flush (145 ms) than in Fabric (87 ms),
  and most of the flush is Solid, not our renderer.** The create makes 15,000 host-op calls
  (3,000 `createElement`, 2,000 `createTextNode`, 3,000 `setProperty`, 5,000 `insertNode`,
  2,000 `getFirstChild`), each constant-time: every row is appended without an anchor, so
  nothing searches a children array. Replaying that recorded call sequence on the device,
  without Solid, takes 20.6 ms median (15–30), so our host ops are at most ~14% of the flush.
  The other ~125 ms is Solid's reactive work (signals, `For`, effects), the vendored universal
  renderer and the core components. Under Node with Solid's production builds, a V8 CPU
  profile of the same scenario put Solid at 59% of the time, GC at 16%, the universal
  renderer at 7% and our host ops at 2%. Hermes has no JS sampling profiler in this release
  build (`HermesInternal` doesn't expose one), so the device split comes from the replay.
  Altogether, creating 1,000 rows on the device: ~125 ms Solid and the layers above us, ~20 ms
  host ops, 22.5 ms building ShadowNodes over JSI, 87 ms in Fabric (84 of them layout).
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
  Yoga, not in our renderer, and M2 will pay it too. React submits the same trees, so it
  should behave the same, but that hasn't been run. Why an insert changes the constraints
  that sibling texts are measured with is still open; Yoga's measurement caching is the place
  to look. Recycling lists (M5) bound it by keeping lists short.
- **Build cost is per dirty path, as designed.** A change 50 levels deep clones 52 nodes in
  0.8 ms. Updating 100 rows clones 302.
- **Most of a small update's total is waiting for the frame.** `counter` is on screen 17.7 ms
  after the write, but only 2 ms of that is JS.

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
