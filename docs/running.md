# Running the example app on Android

How to build and run `apps/example`, what to check, and where failures usually come from. The
emulator is the only device it has run on. iOS isn't built.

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

`android` builds the C++ libraries for the device's ABI only (`--active-arch-only`); C++ is
almost all of a clean build, about 95 s per ABI.

Start Metro first: `android` passes `--no-packager`. Without it, on Linux the CLI tends to run
Metro inside its own process and block on it, so Gradle never starts.

`pnpm check:bundle` bundles the app and fails if React gets in: run it first when something
looks wrong.

The app opens on the playground menu (`src/Playground.tsx`); each demo opens above it in a native
stack. `--es screen <id>` opens a demo directly, with the menu under it:

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen basics
```

## Check, in order

1. **Gradle build.** The workspace uses `node-linker=hoisted`, so the example's Gradle files
   point at the root `node_modules`, three directories up: `android/settings.gradle` (two
   `includeBuild` lines) and the `react {}` block in `android/app/build.gradle`
   (`reactNativeDir`, `codegenDir`, `cliFile`, `hermesCommand`). A "cannot find
   gradle-plugin", codegen or hermesc error almost certainly comes from one of these paths.

   The renderer's `SolidNative`, core's `SolidCore` and animated's `SolidUI` are autolinked C++
   TurboModules (`react-native.config.js` in each package): Gradle runs codegen for the package's
   `specs/`, builds its `cpp/CMakeLists.txt` into `libappmodules.so`, and registers it in the
   generated `autolinking.cpp`. Gradle caches the autolinking config
   (`android/build/generated/autolinking/autolinking.json`) until a lockfile changes: after
   changing a package's `react-native.config.js` or `codegenConfig`, delete that file
   (`npx react-native config` in `apps/example` shows what it should contain).
2. **The bundle loads.** Expected warnings: Metro says
   `react-native/src/private/setup/setUpPerformance` isn't in RN's `exports`, and logcat has one
   "Deep imports from the 'react-native' package are deprecated" per RN module the Metro config
   redirects. JS errors show in the dev overlay (debug builds, docs/dx.md), Metro's terminal, and
   `adb logcat ReactNativeJS:V ReactNative:V *:S`.
3. **First mount.** The playground menu shows. **Basics** has a counter, a list and an async
   section that shows "Loading…" for 800 ms, then "Page 1 loaded". A blank screen usually means:
   - The process dies about 10 s after the bundle loads (`Out of memory: Killed process` in
     logcat): a prop carries a huge or cyclic object, which native's props conversion follows
     until the OOM killer steps in. React's dev JSX transforms add one (`__self`): check the Babel
     config isn't running them (docs/architecture.md, §14), then restart Metro with
     `--reset-cache`.
   - `registerApp` (`packages/renderer/src/surface.ts`) didn't run: native calls
     `RN$AppRegistry.runApplication("SolidExample", …)` with the root tag.
   - A Fabric call signature differs from `packages/renderer/src/binding.ts`. Compare RN's
     `UIManagerBinding.cpp` with the error in logcat.
4. **Taps.** `+` / `−` change the count; a button darkens while held and doesn't fire if you
   slide off it; long-pressing `+` adds 10. If nothing reacts at all, React loaded and took
   Fabric's single event handler: run `pnpm check:bundle`. Press problems: docs/gestures.md.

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

Each JS commit logs `[SolidCommit] start=… end=… created=… cloned=…`; native logs `schedule t=…`
when a commit produces a mount transaction and `mount start=… end=…` when the UI thread runs it
(`MountLogger.kt`), on the same clock.

The `mounts` screen has one button per case: A; A + B; A, then B in a microtask; A, then B after
`setTimeout 0`. Expect one `[SolidCommit]`, one `schedule` and one `mount` per task (the timer
case is two tasks), plus one more for the press-out task after each tap.

Two or three commits per tap means `SolidNative` isn't linked and the renderer fell back to a
microtask commit. Check that `nativeModuleProxy.SolidNative` exists and that `SolidNativeModule`
is in the generated `autolinking.cpp`.

## Reload and Back

Reloading tears down the RN instance (and the renderer's C++ module with it) while the process
lives; Back stops the surface and keeps the instance. Both must leave the app working. With a
debug build and Metro running:

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen bench   # commits constantly
for i in $(seq 30); do curl -s -X POST localhost:8081/reload; sleep 1; done
adb shell input keyevent 4                                                # Back
adb shell am start -n com.solidexample/.MainActivity --es screen mounts
```

Expect no crash, the same process throughout, and one commit per tap afterwards. Back needs RN's
`BackHandler` loaded (`setup.ts` loads it): Android sends the press to JS, which returns it to the
activity when nothing handles it.

## iOS

Not built (`pod install` not run). The template's Podfile resolves RN with `require.resolve`, so
pnpm's hoisting should be fine. The renderer and animated each have a podspec and an
Objective-C++ module provider, written from RN's documented pure C++ module setup but never
compiled. Core's `SolidCore` module and its text input have no iOS side (`ios: null` in its
`react-native.config.js`).
