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
2. **The bundle loads.** Metro warns that `react-native/src/private/setup/setUpPerformance` isn't in
   RN's `exports`. That's expected and falls back to the file
   (`packages/renderer/src/setup.ts`). Logcat also shows one "Deep imports from the 'react-native'
   package are deprecated" warning per RN module imported by `setup.ts` and `pressability.ts`;
   also expected. LogBox is stubbed (React must never load, see README),
   so JS errors show up in the Metro terminal and in
   `adb logcat ReactNativeJS:V ReactNative:V *:S`, not in an in-app LogBox. A native red box
   may or may not appear.
3. **First mount.** You should see the "Solid Native" title, Counter, List and Async sections.
   The async section shows "Loading…" for 800 ms, then "Page 1 loaded". Most likely causes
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
   - The press state machine misbehaves: check `measure` and `setIsJSResponder`. The fake
     only mimics their signatures (`binding.ts`), and `measure` feeds the press-rect checks.
5. **One mount per tap** (architecture §9.2). Each discrete event should produce exactly one
   `completeRoot` and one native mount. The quick check is to temporarily log in `commitRoot()`
   (`packages/renderer/src/host.ts`) and tap. A quick tap is three events, so it logs three
   commits: touch down (pressed style), touch up (`onPress` and its state change), and the
   `minPressDuration` timer (130 ms) that restores the unpressed style. "Next page" adds a fourth
   when the fetch resolves. A Perfetto/systrace capture shows the native side.

   Taps can be scripted: `adb shell input tap X Y`, `adb shell input swipe X Y X Y 900` for a long
   press, and `adb shell input motionevent DOWN|MOVE|UP X Y` for press-and-slide-off.

## Known gaps

- Fast Refresh: the dev bundle carries `react-refresh`'s runtime, but no Solid HMR is set up, so
  edits need a full reload (`r` in Metro).
- React DevTools and LogBox are intentionally absent.
- iOS: never built (`pod install` not run). The template's Podfile resolves RN with `require.resolve`,
  so hoisting should be fine there.
- Pressable: no `android_ripple`, hover or focus props. Events only bubble for touch, pointer and
  click (`events.ts`). There's no per-event bubbling config or capture phase beyond the responder
  system.
