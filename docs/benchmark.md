# Benchmark

How Solid Native's performance is measured, and the current numbers. Results are JSON files in
`benchmarks/`. Every run is a release build on one Android emulator: AVD `vox_pixel`
(`sdk_gphone64_x86_64`, Android 16, x86_64) on an Intel Core Ultra X7 358H host, RN 0.88.1.
Treat the times as relative: compare runs on the same AVD and host only. There are no physical
device or iOS numbers.

In short: Fabric costs the same under Solid and React; updates are even or favor Solid; creating
and clearing 1,000 rows is close to React. Animations match Reanimated up to 400 boxes and drop
fewer frames past that. `List` scrolls as smoothly as FlatList on about half the CPU.

Layout transitions have their own numbers: docs/transitions.md, "Cost".

## The renderer

### Running it

With an emulator or device connected (`adb devices`):

```bash
JAVA_HOME=/path/to/jdk-17 pnpm bench --build --label my-run
```

- `--build` builds and installs the release APK. Without it the installed app is used; a debug
  build's numbers aren't comparable, and the script warns.
- `--label` names the output, `benchmarks/<label>.json`.
- `--startup N` times N cold starts (default 10, 0 skips them).
- `--scenario NAME` runs one scenario (`apps/example/src/Bench.tsx` lists them).
- `--react` measures the React version ("Compared with React").

A full run takes about 3 minutes plus the build. It leaves `log.tag.SolidMount` at DEBUG (commit
logging); `adb shell setprop log.tag.SolidMount INFO` turns it off.

### How it measures

The `bench` screen mounts each scenario, then runs 5 warm-up and 30 measured steps. A step is one
batch of signal writes in its own timer task. Scenarios use only components and signals.
`apps/example/scripts/bench.mjs` matches timestamps from the bench, the renderer's
`observeCommits` and the native `MountLogger` per step:

| Metric | What it is |
|---|---|
| flush | Solid's reactive flush, including the host ops on the JS mirror. |
| build | Building ShadowNodes over JSI for dirty paths. |
| fabric commit | `completeRoot`: Fabric's commit, Yoga (with text measurement) and diff, on the JS thread. |
| layout | The layout part of the commit, from RN's telemetry, in whole ms. |
| js | From the write to the end of the commit: total JS-thread time. |
| mount | The UI thread applying the mount items. |
| total | From the write until it's on screen (before the frame is drawn). |

It also counts commits, mounts and ShadowNodes created and cloned per step. Results report
median, p95 and min. The same scenario varies by about ±15% between runs on this emulator, so
compare alternating runs, not one each.

### Current numbers

`benchmarks/styling-after-emulator.json`, medians in ms:

| Scenario | js | flush | build | fabric commit | layout | mount | total | cloned |
|---|---|---|---|---|---|---|---|---|
| counter | 1.86 | 0.46 | 0.16 | 1.24 | 1 | 1.26 | 17.7 | 6 |
| deep-50-prop | 1.36 | 0.46 | 0.71 | 0.18 | 0 | 0.49 | 16.8 | 54 |
| list-create-1k | 193 | 78.3 | 20.7 | 90.1 | 87 | 80.1 | 278 | 4 |
| list-clear-1k | 17.5 | 12.2 | 0.06 | 5.43 | 0 | 5.83 | 38.9 | 4 |
| sheet-create-1k | 172 | 62.8 | 19.6 | 88.7 | 85 | 86.2 | 277 | 4 |
| pressables-create-200 | 74.2 | 53.8 | 4.73 | 15.7 | 15 | 8.83 | 90.8 | 4 |
| list-append-1k | 51.2 | 1.66 | 3.57 | 45.9 | 42 | 0.70 | 66.7 | 4 |
| list-remove-first-1k | 21.7 | 1.39 | 5.09 | 15.3 | 7 | 3.50 | 36.5 | 4 |
| list-swap-1k | 16.5 | 1.56 | 4.30 | 10.6 | 2 | 30.2 | 63.1 | 4 |
| list-update-every-10th-1k | 28.1 | 4.84 | 8.22 | 15.0 | 9 | 2.04 | 35.0 | 304 |

`sheet-*` is `list-*` with styles from a module-level `StyleSheet.create`. Startup, process start
to first mount: 116 ms median.

What they mean for app code:

- **One commit and one mount per step**, in every scenario (docs/architecture.md §9.2).
- **Cost is per dirty path.** A change 50 levels deep clones 54 nodes in 0.7 ms; updating 100
  rows clones 304.
- **A small update is mostly waiting for the frame**: `counter` is on screen 17.7 ms after the
  write, 2 ms of it JS.
- **Inserting into a long list re-measures every row's text.** Appending one row to 1,000 spends
  about 42 ms in Yoga, mostly in `TextLayoutManager.measureText`. React pays it too; texts with a
  fixed size avoid it, and `List` bounds it by keeping few rows mounted. Why an insert changes the
  constraints sibling texts are measured with is open.
- **Creating rows costs an effect per dynamic `Text` child.** Compiled JSX passes `{row.id}` as a
  getter whether or not it can change; under Hermes call count is roughly cost.

### What keeps the renderer fast

- **Static props are set once.** `View` and `Text` read their props' descriptors: static values
  are set once, getters share one effect. Merged or proxied props (`{...rest}`) go through
  `spread`, which makes an effect even when every prop is static: about 2.5 times the flush for
  1,000 rows. Keep spreads off hot rows.
- **Taps attach to one gesture host per window**, not a detector per `Pressable` or pressable
  text (docs/gestures.md). A detector each adds a host node per pressable (about 100 ms to mount
  200 against 75–81).
- **`StyleSheet` styles are static at compile time, and colors are cached** (docs/styling.md). A
  hoisted style compiled as a getter costs one effect per element, about 16 ms more per 1,000
  rows.
- **Unchanged style keys skip conversion.** Changing `opacity` on 200 views over a big converted
  style takes about 20 ms, against 42 when every key is converted again.

## JSI call costs

What one call into `nativeFabricUIManager` costs (`apps/example/src/JsiBench.tsx`, 2,000 calls
per round, median of 15 rounds):

```bash
adb shell am start -n com.solidexample/com.solidexample.MainActivity --es screen jsi
adb logcat -v raw -s ReactNativeJS:I | grep SolidJsi
```

| Operation | ns |
|---|---|
| Call a trivial binding method, read once | 14 |
| Same, read on every call | 225 |
| `createNode` RCTView, no props | 3,122 |
| `createNode` RCTText, 2 style props | 6,178 |
| `appendChild` | 292 |
| `cloneNodeWithNewProps`, 1 prop | 3,323 |
| One benchmark row (5 `createNode`, 5 `appendChild`) | 17,452 |

- **Crossing into C++ is cheap; Fabric's node construction isn't.** About three quarters of
  `createNode` is Fabric parsing props, which looks up every prop the component knows, so an
  empty View still costs 3 µs.
- **Reading a binding method costs 16 times calling it.** `getFabric()` reads them once.

### Props from C++

`apps/example/android/app/src/main/jni/SolidBench.cpp` calls `UIManager::createNode` directly, as
a C++ binding would (the `cpp-*` lines on the JSI screen). Converting props in C++ doesn't help
(the same reads happen, then Android copies the map); keeping nodes in C++ saves about 0.7 µs per
View; batching saves at most about 2 ms per 1,000 rows. That's why the renderer uses the stock
binding (docs/architecture.md §4).

C++ that calls Fabric must compile with RN's `folly_FLAGS` (in the app's `CMakeLists.txt`), or
`folly::dynamic` doesn't match libreactnative's and the first `createNode` crashes. A C++
TurboModule is reachable in bridgeless mode as `nativeModuleProxy.<name>`, not
`__turboModuleProxy`.

## Compared with React

The same scenarios in ordinary React (`apps/example/react-bench/index.js`: memoized rows keyed by
id), in the same native app. `pnpm bench --build --react --label react-emulator` builds it as
`com.solidexample.react`, next to the Solid app.

React has no commit hook here, so this compares time until native schedules the mount.
`benchmarks/react-emulator.json` against `benchmarks/m1-emulator.json`, medians in ms. The Solid
side predates the work in "What keeps the renderer fast": rerun both before quoting a ratio.

| Scenario | Solid | React | Solid total | React total |
|---|---|---|---|---|
| counter | 1.92 | 2.00 | 17.6 | 17.6 |
| deep-50-prop | 1.50 | 3.26 | 16.9 | 16.9 |
| list-create-1k | 174 | 167 | 263 | 223 |
| list-clear-1k | 18.0 | 14.5 | 41.9 | 19.2 |
| list-append-1k | 56.7 | 50.1 | 66.8 | 66.5 |
| list-swap-1k | 16.5 | 20.4 | 66.7 | 65.4 |
| list-update-every-10th-1k | 26.6 | 31.0 | 35.9 | 35.6 |

- **Fabric costs the same under both**: layout and mount match within a few ms.
- **Updates are even or favor Solid.** A prop 50 levels down takes half React's time (React
  re-renders 50 components; Solid updates the leaf). Updating 100 rows favors Solid by 14%, swap
  by 19%; append favors React by 13%.
- **Creating and clearing are close.** What's left is mostly the effect per `Text` child and
  disposing those effects.

## Animations against Reanimated

`pnpm bench:boxes` launches the `boxes` screen with N boxes in both release apps
(`src/BoxesBench.tsx`, and Reanimated 4.8.1 in `react-bench/index.js`). Each box loops its own
animation through a worklet that sets `translateX` and `rotate`; JS does nothing after setup.
Frames come from `dumpsys gfxinfo framestats`, CPU from `/proc`. On the emulator a frame's GPU
work alone is about 20 ms, so frames overlap and 60 fps holds above 16.7 ms.

`benchmarks/boxes-emulator.json`, 60 Hz, median of 3 rounds:

| N | | fps | dropped | anim (ms, median / p90) | process CPU |
|---|---|---|---|---|---|
| 200 | Solid | 60.0 | 0.2% | 6.5 / 7.3 | 54.1% |
| 200 | Reanimated | 60.1 | 0.0% | 7.2 / 8.3 | 58.2% |
| 400 | Solid | 59.5 | 1.0% | 11.3 / 13.5 | 88.6% |
| 400 | Reanimated | 60.0 | 0.2% | 9.4 / 13.7 | 85.7% |
| 800 | Solid | 52.3 | 13.1% | 17.3 / 22.2 | 127.6% |
| 800 | Reanimated | 46.9 | 21.9% | 18.5 / 21.2 | 123.6% |
| 1600 | Solid | 26.0 | 56.7% | 35.3 / 38.1 | 124.9% |
| 1600 | Reanimated | 22.9 | 61.8% | 38.5 / 42.4 | 123.9% |

Both hold 60 fps to 400 boxes and take 22–30 µs per box per frame; past that Solid drops fewer
frames. Process CPU is within a few points; JS thread CPU is 0% in both.

**Every UI update is committed, not written to views.** The animation backend's direct path
builds a JNI map per view per frame, and Android's mount override copies the view's props. One
commit per flush, merged per view, runs 55 fps at 800 boxes against 50 for direct writes. Turning
the mount override flag off would be faster still (58.5), but then a later JS commit that touches
the view mounts a stale value for one frame. docs/animated.md has the details.

To profile like this (the app's manifest is `<profileable android:shell="true"/>`):

```sh
adb root
adb shell simpleperf record -p $(adb shell pidof com.solidexample) -g --duration 10 -o /data/local/tmp/perf.data
adb shell simpleperf report -i /data/local/tmp/perf.data --sort comm,dso,symbol -g caller
```

For symbols in RN's C++, point `binary_cache_builder.py -lib` at
`apps/example/android/app/build/intermediates/cxx/RelWithDebInfo/*/obj/x86_64` (an unstripped
`libreactnative.so`).

## Lists against FlatList

`pnpm bench:list` launches the `listbench` screen in both release apps: `src/ListBench.tsx` with
`List` (docs/list.md), and FlatList at its defaults. Both render 10,000 rows of 1 to 3 lines with
unknown heights; the script flings the list every 700 ms for 10 s.

`benchmarks/list-emulator.json`, median of 3 rounds:

| | mount | janky frames | ui (ms, median / p90 / p99) | JS thread CPU | process CPU |
|---|---|---|---|---|---|
| Solid `List` | 39 ms | 0.3% | 0.9 / 7.5 / 12.8 | 6.4% | 26.9% |
| FlatList | 43 ms | 0.2% | 1.7 / 5.8 / 7.7 | 25.4% | 49.6% |

- **Both scroll at 60 fps.** No blank areas show in screenshots taken mid-fling (they aren't
  measured).
- **`List` uses about half the CPU.** A recycled row only updates the props that read its item,
  and it keeps one screen rendered on each side against FlatList's ten.
- **`List` has a longer main-thread tail** (p99 12.8 ms against 7.7), when one commit mounts
  several rebound rows. Neither missed frames for it.

## Not covered

- Startup is only the first mount; no time to interactive.
- JS memory and GC.
- Per-frame tracing of the UI thread (RN emits its trace sections only when built with tracing).
- Physical devices and iOS.
