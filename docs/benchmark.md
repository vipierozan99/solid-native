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
| js | `t0` → `end` | Total time on the JS thread. |
| mount wait | `end` → mount start | Waiting for the UI thread, which mounts on the next frame. |
| mount | mount start → end | The UI thread applying the mount items to Android views. |
| total | `t0` → mount end | The write until it's on screen (before the frame is drawn). |

It also records, per step, the number of commits, schedules, mounts and the ShadowNodes created
and cloned. Each should be the same in every run. Startup is timed over cold launches of the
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

`benchmarks/m1-emulator.json`: release build of the code in the commit that adds this file
(the JSON records its parent, `32aff54`), RN 0.88.1, AVD `vox_pixel` (`sdk_gphone64_x86_64`,
Android 16, x86_64) on an Intel Core Ultra X7 358H host. The emulator isn't a phone: x86_64 instead of arm64, and host load
leaks in. Its absolute times don't predict a device; comparing M1 and M2 on the same AVD is
what it's for.

Medians in ms (p95 in the JSON):

| Scenario | js | flush | build | fabric commit | mount | total | created | cloned |
|---|---|---|---|---|---|---|---|---|
| counter | 1.98 | 0.52 | 0.17 | 1.26 | 1.28 | 17.7 | 0 | 4 |
| deep-50-prop | 1.45 | 0.47 | 0.78 | 0.17 | 0.46 | 16.9 | 0 | 52 |
| list-create-1k | 253 | 145 | 22.6 | 86.2 | 74.0 | 349 | 5000 | 2 |
| list-clear-1k | 24.5 | 20.0 | 0.03 | 4.41 | 4.48 | 38.6 | 0 | 2 |
| list-append-1k | 55.5 | 1.96 | 5.50 | 48.0 | 0.52 | 66.8 | 5 | 2 |
| list-remove-first-1k | 23.3 | 1.40 | 6.73 | 15.2 | 3.31 | 36.2 | 0 | 2 |
| list-swap-1k | 13.1 | 1.38 | 3.74 | 7.73 | 33.6 | 66.4 | 0 | 2 |
| list-reverse-1k | 23.0 | 12.6 | 2.97 | 7.49 | 33.0 | 66.0 | 0 | 2 |
| list-update-every-10th-1k | 29.7 | 11.2 | 4.57 | 14.0 | 2.77 | 35.7 | 0 | 302 |

Startup, process start to first mount: 94 ms median (process → bundle 51, bundle → first
commit 13, first commit → mounted 30). In both runs, one cold start in ten took about 0.9 s, all
of it between the first commit and its mount.

What stands out:

- **One commit and one mount per step, in every scenario.** §9.2 holds for single-task updates.
- **Creating 1,000 rows spends more time in Solid's flush (145 ms) than in Fabric (86 ms).**
  The flush includes our mirror-tree host ops, and this breakdown can't separate those from
  Solid's own work. A JS profile (Hermes sampling profiler) would.
- **`completeRoot` dominates small list edits.** Appending one row to 1,000 costs 48 ms in
  Fabric's commit, three times the cost of removing one (15 ms). That's native work (layout,
  likely text measurement of siblings, and the diff), so M2 inherits it unless it changes what
  Fabric relayouts. Worth a Perfetto trace before M2 starts.
- **Build cost is per dirty path, as designed.** A change 50 levels deep clones 52 nodes in
  0.8 ms. Updating 100 rows clones 302.
- **Most of a small update's total is waiting for the frame.** `counter` is on screen 17.7 ms
  after the write, but only 2 ms of that is JS.

## Not covered yet

- Startup is only the demo app's first mount. There's no app-level time to interactive.
- JS memory and GC aren't recorded.
- No per-frame tracing: a Perfetto capture of a scenario would show the native split
  (layout, diff, mount) that `fabric commit` and `mount` lump together. RN only emits its
  trace sections when built with tracing enabled.
- No physical device and no iOS.
