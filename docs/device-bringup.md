# First run on an Android emulator

Everything so far has run against `FakeFabric` in Node. This is the checklist for the first
run on a real runtime: what to run, what to check in order, and where each failure most
likely comes from.

## Prerequisites

- Node `^22.13`, `^24.3` or `>= 26` (react-native 0.88.1's `engines`), pnpm 10 (`corepack enable`).
- JDK 17+, Android SDK with platform 37 and build tools 37.0.0, NDK 27.1.12297006 (Gradle
  downloads what's missing if the SDK licenses are accepted). `ANDROID_HOME` set.
- A running emulator (`adb devices` lists it).

## Run

From the repo root:

```bash
pnpm install
```

```bash
pnpm --filter solid-native-example start
```

In a second terminal:

```bash
pnpm --filter solid-native-example android
```

Before touching the device, `pnpm check:bundle` confirms Metro can bundle the app and that
React isn't in it.

## Check, in order

1. **Gradle build.** The example lives in a pnpm workspace with `node-linker=hoisted`, so its
   Gradle files point at the root `node_modules`, three directories up:
   `android/settings.gradle` (two `includeBuild` lines) and the `react {}` block in
   `android/app/build.gradle` (`reactNativeDir`, `codegenDir`, `cliFile`, `hermesCommand`).
   These build as-is (verified with JDK 17 and Gradle 9.4.1; a clean build takes about 3 min). A
   "cannot find gradle-plugin", codegen or hermesc error almost certainly comes from one of these paths.

   The renderer's C++ module, SolidNative, is autolinked as a pure C++ TurboModule
   (`packages/renderer/react-native.config.js`): Gradle runs codegen for
   `packages/renderer/specs/` into `app/build/generated/source/codegen/pureCxx/SolidNativeSpec`,
   builds `packages/renderer/cpp/CMakeLists.txt` into the app's `libappmodules.so`, and
   registers the module in the generated `autolinking.cpp`. The app's own `jni/` folder only
   adds the example's modules (SolidBench, SolidUISpike). Gradle caches the autolinking config
   (`android/build/generated/autolinking/autolinking.json`) and only refreshes it when a lockfile
   changes. After changing a workspace package's `react-native.config.js` or `codegenConfig`,
   delete that file (or run `npx react-native config` in `apps/example` to check what it
   should contain).
2. **The bundle loads.** Metro warns that `react-native/src/private/setup/setUpPerformance` isn't in
   RN's `exports`. That's expected and falls back to the file
   (`packages/renderer/src/setup.ts`). Logcat also shows one "Deep imports from the 'react-native'
   package are deprecated" warning per RN module the Metro config redirects to
   (`packages/metro-config/react-native-without-react.js`); also expected. LogBox is stubbed (React must never load, see README),
   so JS errors show up in the Metro terminal and in
   `adb logcat ReactNativeJS:V ReactNative:V *:S`, not in an in-app LogBox. A native red box
   may or may not appear.
3. **First mount.** You should see the "Solid Native playground" menu. Open **Basics** (or
   launch with `--es screen basics`): the "Solid Native" title, Counter, List and Async sections.
   Back, or the "‹ Playground" button, returns to the menu. The async section shows "Loading…" for 800 ms, then "Page 1 loaded". Most likely causes
   of a blank screen:
   - The process dies about 10 s after the bundle loads, with `Out of memory: Killed process` in
     `adb logcat` and nothing from JS: a prop carries a huge or cyclic object, and native's
     `RawProps` conversion allocates until the OOM killer steps in. The first device run hit
     this. `@react-native/babel-preset` adds `__self` (the global object) and `__source` to every
     JSX element in dev, and Solid passed them on as props. The renderer now drops both in
     `setProperty` (`host.ts`), and `apps/example/babel.config.js` also turns those transforms off
     with `useTransformReactJSXExperimental: true`. After changing the Babel config, restart Metro
     with `--reset-cache`.
   - `RN$AppRegistry` didn't take: `registerApp` in `packages/renderer/src/surface.ts`, called
     from `apps/example/index.js`. Native calls `RN$AppRegistry.runApplication("SolidExample", …)`
     with the `rootTag`.
   - A Fabric call signature differs from what `packages/renderer/src/binding.ts` assumes. Check
     the RN 0.88 `UIManagerBinding.cpp` and the error text in logcat.
   - Prop parsing: colors are sent as signed ARGB ints (`props.ts`). Styles are flattened in
     JS and sent as flat props.
4. **Taps.** `+` / `−` change the count. A button darkens while held and doesn't fire if you
   slide off it. Long-pressing `+` adds 10. A tap plays the Android touch sound if system
   touch sounds are on. List buttons insert, remove and reverse rows. "Next page" dims the
   text to 0.4 while loading and keeps the old text until the new page arrives.
   - Nothing reacts at all: someone else registered Fabric's single event handler, which
     means React loaded. Run `pnpm check:bundle`.
   - The press state machine misbehaves: check `measure`, which feeds the press-rect checks
     (the fake only mimics its signature, `binding.ts`), and the gesture events
     (docs/gestures.md).
5. **One mount per task** (architecture §9.2). Turn on commit logging, which covers both sides,
   and open the checks screen:

   ```bash
   adb shell setprop log.tag.SolidMount DEBUG   # read at app start; DEBUG→INFO turns it off
   adb shell am force-stop com.solidexample
   adb shell am start -n com.solidexample/.MainActivity --es screen mounts
   adb logcat -s SolidMount:D ReactNativeJS:V
   ```

   Each JS `completeRoot` logs `[SolidCommit] start=… end=… created=… cloned=…`
   (`observeCommits`, `apps/example/src/Root.tsx`). Native logs `schedule t=…` when a commit
   produces a mount transaction and `mount start=… end=…` when the UI thread runs it
   (`MountLogger.kt`). Both sides use the same monotonic clock in ms, so the times compare
   directly. Expect exactly one `[SolidCommit]`, one `schedule` and one `mount` per task. On
   the emulator, release build:

   | Button | JS commits in the tap's task (M1 → now) | Native mounts |
   |---|---|---|
   | A | 2 → 1 | 1 |
   | A + B | 2 → 1 | 1 |
   | A, then B in a microtask | 3 → 1 | 1 |
   | A, then B after `setTimeout 0` | 2 → 1, then 1 in the timer's task | 1, then 1 |

   RN's event loop runs each task, then its microtasks, then an "update the rendering" step
   that drains a queue of rendering updates; Fabric's mount is one of them
   (`RuntimeScheduler_Modern.cpp`, `Scheduler::uiManagerDidFinishTransaction`). In M1 the
   renderer committed in a microtask, so a tap's down and up events (delivered in one batch)
   and promise continuations made a task commit 2–3 times; native mounted only the last tree.
   Now the renderer's C++ module (`packages/renderer/cpp/SolidNativeModule.cpp`) queues the
   commit as a rendering update, so it runs once, after every microtask, and the mount it
   produces is drained in the same step. Discrete events still run Solid's pending work
   immediately, so the next event in a batch sees the previous one's writes. Each tap is also
   followed by the press-out task (the 130 ms `minPressDuration` timer), with its own commit
   and mount.

   If the logs show 2–3 commits per tap, the app isn't linking the module: check that
   `nativeModuleProxy.SolidNative` exists (the renderer falls back to a microtask commit
   without it) and that `SolidNativeModule` appears in the generated `autolinking.cpp`
   (step 1).

   Taps can be scripted: `adb shell input tap X Y`, `adb shell input swipe X Y X Y 900` for a long
   press, and `adb shell input motionevent DOWN|MOVE|UP X Y` for press-and-slide-off.

6. **Lifecycle.** Reloading tears down the React instance (and with it the renderer's C++
   module and its JS callback) while the process lives; Back stops the surface and keeps the
   instance. Both must leave the app working. With a debug build and Metro running:

   ```bash
   adb shell am start -n com.solidexample/.MainActivity --es screen bench   # commits constantly
   for i in $(seq 30); do curl -s -X POST localhost:8081/reload; sleep 1; done
   adb shell input keyevent 4                                                # Back
   adb shell am start -n com.solidexample/.MainActivity --es screen mounts
   ```

   On the emulator: 30 reloads at random 0.2–4 s intervals during the benchmark, then 5
   Back/reopen cycles, with no crash, the same process throughout, and one commit per tap
   afterwards. Back did nothing before `setup.ts` loaded RN's `BackHandler`: Android sends the
   press to JS, and `BackHandler` is what returns it to the activity when nothing handles it.

## Known gaps

- Fast Refresh: the dev bundle carries `react-refresh`'s runtime, but no Solid HMR is set up, so
  edits need a full reload (`r` in Metro).
- React DevTools and LogBox are intentionally absent.
- iOS: never built (`pod install` not run). The template's Podfile resolves RN with `require.resolve`,
  so hoisting should be fine there. The renderer's module has a podspec
  (`packages/renderer/SolidNative.podspec`) and an Objective-C++ provider
  (`packages/renderer/ios/`) that codegen's `modulesProvider` points at, written from RN's
  documented pure C++ module setup but never compiled.
- Pressable: no `android_ripple`, hover or focus props.
- Events follow RN's base view config: bubbling types run `on<Name>Capture` from the root
  down, then `on<Name>` back up; everything else is direct. Native components with their own
  event types must call `registerEventTypes` (`events.ts`); RN's view configs aren't read.
