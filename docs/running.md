# Running the example app on Android

How to build and run `apps/example`, what to check, and where failures usually come from. The
emulator is the only device it has run on. iOS has never been built.

## Prerequisites

- Node `^22.13`, `^24.3` or `>= 26` (react-native 0.88.1's `engines`), pnpm 10
  (`corepack enable`).
- JDK 17+, Android SDK with platform 37 and build tools 37.0.0, NDK 27.1.12297006 (Gradle
  downloads what's missing if the SDK licenses are accepted). `ANDROID_HOME` set.
- A running emulator or device (`adb devices` lists it).

## Run

```bash
pnpm install
pnpm --filter solid-native-example start     # Metro first; keep it running
pnpm --filter solid-native-example android   # second terminal: build, install, open
```

`android` passes `--active-arch-only`: Gradle builds the C++ libraries for the device's ABI only.
C++ is almost all of a clean build (455 of 490 s of task time, about 95 s per ABI; Skia 181 s,
the app's own modules 131 s, measured Dec 2026), so building all four takes about four times as long.

Start Metro before `android`: the script passes `--no-packager`, so it never starts Metro itself.
Without that flag and with no Metro on 8081, the CLI tries to open Metro in a new terminal; on
Linux it usually finds none, runs Metro inside its own process and blocks on it, so Gradle never
starts.

`pnpm check:bundle` bundles the app and fails if React gets in. Run it before touching the device
when something looks wrong.

The app opens on the playground menu (`src/Playground.tsx`), the first screen of a native stack
(`@vipierozan99/solid-native-navigation`). Each demo opens above it with a native header: its back arrow, or
Back, returns to the menu. `--es screen <id>` opens a demo directly, with the menu under it:

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen basics
```

## Check, in order

1. **Gradle build.** The workspace uses `node-linker=hoisted`, so the example's Gradle files
   point at the root `node_modules`, three directories up: `android/settings.gradle` (two
   `includeBuild` lines) and the `react {}` block in `android/app/build.gradle`
   (`reactNativeDir`, `codegenDir`, `cliFile`, `hermesCommand`). A "cannot find
   gradle-plugin", codegen or hermesc error almost certainly comes from one of these paths.

   The renderer's `SolidNative`, core's `SolidCore` and animated's `SolidUI` C++ modules are
   autolinked as C++ TurboModules (`react-native.config.js` in each package): Gradle runs codegen for the
   package's `specs/`, builds its `cpp/CMakeLists.txt` into the app's `libappmodules.so`, and
   registers the module in the generated `autolinking.cpp`. The app's own `jni/` folder only adds
   the example's measurement modules (SolidBench, SolidUISpike). Gradle caches the autolinking
   config (`android/build/generated/autolinking/autolinking.json`) and refreshes it only when a
   lockfile changes. After changing a package's `react-native.config.js` or `codegenConfig`,
   delete that file (`npx react-native config` in `apps/example` shows what it should contain).
2. **The bundle loads.** Expected warnings: Metro says
   `react-native/src/private/setup/setUpPerformance` isn't in RN's `exports` (it falls back to the
   file), and logcat has one "Deep imports from the 'react-native' package are deprecated" per RN
   module the Metro config redirects (`packages/metro-config/react-native-without-react.js`). JS
   errors show in the dev overlay (debug builds, docs/dx.md), in Metro's terminal, and in
   `adb logcat ReactNativeJS:V ReactNative:V *:S`.
3. **First mount.** The playground menu shows. **Basics** has a counter, a list and an async
   section that shows "Loading…" for 800 ms, then "Page 1 loaded". A blank screen usually means:
   - The process dies about 10 s after the bundle loads, with `Out of memory: Killed process` in
     logcat: a prop carries a huge or cyclic object, and native's `RawProps` conversion allocates
     until the OOM killer steps in. This was `__self` from React's dev JSX transforms
     (docs/architecture.md, §14). After changing the Babel config, restart Metro with
     `--reset-cache`.
   - `registerApp` (`packages/renderer/src/surface.ts`) didn't run: native calls
     `RN$AppRegistry.runApplication("SolidExample", …)` with the root tag.
   - A Fabric call signature differs from `packages/renderer/src/binding.ts`. Compare RN's
     `UIManagerBinding.cpp` with the error in logcat.
4. **Taps.** `+` / `−` change the count; a button darkens while held and doesn't fire if you
   slide off it; long-pressing `+` adds 10. If nothing reacts at all, someone else registered
   Fabric's single event handler, which means React loaded: run `pnpm check:bundle`. For press
   problems, see docs/gestures.md.

Taps can be scripted: `adb shell input tap X Y`, `adb shell input swipe X Y X Y 900` for a long
press, `adb shell input motionevent DOWN|MOVE|UP X Y` for press and slide off.

## One commit per task

docs/architecture.md §9.2. Commit logging covers both sides:

```bash
adb shell setprop log.tag.SolidMount DEBUG   # read at app start; INFO turns it off
adb shell am force-stop com.solidexample
adb shell am start -n com.solidexample/.MainActivity --es screen mounts
adb logcat -s SolidMount:D ReactNativeJS:V
```

Each JS `completeRoot` logs `[SolidCommit] start=… end=… created=… cloned=…` (`observeCommits`,
`apps/example/src/Root.tsx`). Native logs `schedule t=…` when a commit produces a mount
transaction and `mount start=… end=…` when the UI thread runs it (`MountLogger.kt`). Both use the
same monotonic clock in ms.

The `mounts` screen (`src/MountChecks.tsx`) has one button per case: A; A + B; A, then B in a
microtask; A, then B after `setTimeout 0`. Expect one `[SolidCommit]`, one `schedule` and one
`mount` per task (the timer case is two tasks). Each tap is also followed by the press-out task
(the 130 ms minimum press duration), with its own commit and mount. Checked on the emulator,
release build.

Two or three commits per tap means the app isn't linking `SolidNative`: the renderer then falls
back to a microtask commit. Check that `nativeModuleProxy.SolidNative` exists and that
`SolidNativeModule` is in the generated `autolinking.cpp`.

## Reload and Back

Reloading tears down the React instance (and with it the renderer's C++ module and its JS
callback) while the process lives; Back stops the surface and keeps the instance. Both must leave
the app working. With a debug build and Metro running:

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen bench   # commits constantly
for i in $(seq 30); do curl -s -X POST localhost:8081/reload; sleep 1; done
adb shell input keyevent 4                                                # Back
adb shell am start -n com.solidexample/.MainActivity --es screen mounts
```

On the emulator: 30 reloads at random 0.2–4 s intervals during the benchmark, then 5 Back and
reopen cycles, with no crash, the same process throughout, and one commit per tap afterwards.
Back needs RN's `BackHandler` loaded (`setup.ts` loads it): Android sends the press to JS, and
`BackHandler` returns it to the activity when nothing handles it.

## iOS

Never built (`pod install` not run). The template's Podfile resolves RN with `require.resolve`,
so hoisting should be fine. The renderer's module has a podspec
(`packages/renderer/SolidNative.podspec`) and an Objective-C++ provider (`packages/renderer/ios/`)
that codegen's `modulesProvider` points at, written from RN's documented pure C++ module setup
but never compiled. The same holds for `packages/animated`.
