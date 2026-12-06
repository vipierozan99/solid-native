# Solid Native

A native layer for Solid 2.0 on React Native's bridgeless architecture (Fabric, JSI). See
[docs/architecture.md](docs/architecture.md) for the design, decisions and milestones, and
[docs/parity.md](docs/parity.md) for where it stands against React Native + Expo, feature by feature.

**Status: M4 on Android.** M1 and M2 are done on the Android emulator: Solid renders through Fabric,
commits once per task, and creates and clears 1,000-row lists within 15% of React.
`@solid-native/animated` drives props from the UI thread ([docs/animated.md](docs/animated.md)), and
`TextInput` formats typed text there before it's drawn ([docs/textinput.md](docs/textinput.md)).
iOS has never been built. [docs/device-bringup.md](docs/device-bringup.md) has the device checks.
Debugging: RN DevTools with an Elements tab for the native view tree, plus Console, Sources and
Network ([docs/devtools.md](docs/devtools.md)).

## Layout

| Package | What it is |
|---|---|
| `packages/renderer` (`@solid-native/renderer`) | Solid universal renderer over `nativeFabricUIManager`: JS host-node mirror, one batched commit per flush, event routing, surface start/stop, JSX types. `./testing` exports `FakeFabric`. |
| `packages/core` (`@solid-native/core`) | `View`, `Text` (nested text becomes `RCTVirtualText`), `Pressable` (RN's press behavior on an RNGH tap), `ScrollView` (an RNGH Native gesture, `keyboardShouldPersistTaps`, `keyboardDismissMode`), `TextInput` (native-owned text, commands, UI-thread `format`), `List`, and the component kit: `Image`, `Switch`, `ActivityIndicator`, `Modal`, `SafeAreaView` and `SafeAreaProvider` (on react-native-safe-area-context, insets as signals), `KeyboardAvoidingView`, `StatusBar`, `RefreshControl`, `Keyboard` ([docs/components.md](docs/components.md)); `StyleSheet`, `PlatformColor`, RN's style types and CSS-like values, the environment as signals (`windowDimensions()`, `colorScheme()`), and RN's imperative APIs (`Alert`, `Linking`, `Share`, …) ([docs/styling.md](docs/styling.md)). |
| `packages/animated` (`@solid-native/animated`) | UI-thread values: `createUIValue`, `createUIMemo`, `toUI`, `toJS`, UI values in style props (colors too), `withTiming`/`withSpring`/`withDecay`, `withDelay`/`withSequence`/`withRepeat`, `on<Event>UI` handlers, and entering/exiting, layout and shared transitions ([docs/transitions.md](docs/transitions.md)). Its API next to Reanimated's: [docs/animated.md](docs/animated.md), "Compared with Reanimated". Graph on the worklets UI runtime, C++ module over RN's AnimationBackend. `./babel` rejects JS signals in worklets; `./testing` runs the graph in Node. |
| `packages/gestures` (`@solid-native/gestures`) | Gestures on react-native-gesture-handler 3.5's native recognizers, driven from Solid: `create<Kind>Gesture`, relations and composition, `GestureDetector`, a root view and gesture host around every surface (no `GestureHandlerRootView` to write). Core's `Pressable`, `ScrollView`, `<Text onPress>` and `Switch` are gestures in it. Callbacks run in JS, or on the UI thread when they're worklets. `./testing` exports `FakeGestureHandler` ([docs/gestures.md](docs/gestures.md)). |
| `packages/navigation` (`@solid-native/navigation`) | A native stack on react-native-screens ([docs/navigation.md](docs/navigation.md)). |
| `packages/expo` (`@solid-native/expo`) | Expo's runtime without React, a config plugin for `expo prebuild`, and Expo modules' views as Solid components. |
| `packages/metro-config`, `packages/babel-preset`, `packages/create-solid-native` | `withSolidNative(config)` for Metro, the Babel preset (Solid's JSX, worklets), and the app template's generator. |
| `apps/example` | Bare RN 0.88.1 app (Android/iOS) on a React-free startup. Opens on a playground menu (`src/Playground.tsx`) with a demo of each feature (basics, components, the component kit, text input, UI values, scroll and pan, swipe rows, motion, bottom sheet, animation gallery, fetch with Solid 2's async, console logging for DevTools) and the checks and measurements (mount checks, the animation and renderer benchmarks, the UI-thread spike, the same-frame check, registry growth); Back or the "‹ Playground" button returns to it. `--es screen <id>` opens a screen directly, still with the way back; JSI call costs (`jsi`) opens only that way. `pnpm check:bundle` bundles it and fails if React gets in. |

JSX is compiled by `@solidjs/babel-plugin` with `generate: "universal"` and
`moduleName: "@solid-native/renderer"` (see `vitest.config.ts`; Metro will use the same config).

## Commands

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm typecheck
```

## How M1 works

- `HostNode` (`packages/renderer/src/host.ts`) mirrors each host element: children, current
  native props, pending prop diff, and the last ShadowNode built for it.
- Solid's renderer ops mutate mirrors and mark the node and its ancestors dirty. One
  microtask commit per Solid flush rebuilds only dirty paths: `createNode` for new nodes,
  `cloneNodeWithNewProps` / `cloneNodeWithNewChildren(AndProps)` for changed ones. Then
  `completeRoot` runs once. Clean subtrees keep their ShadowNode pointer, so Fabric's differ
  skips them.
- Discrete events (taps) flush and commit synchronously. Continuous ones (move, scroll,
  layout) wait for the microtask commit.
- Touch events (`onTouchStart` and the rest) bubble and capture like React's, but only
  observe: there's no JS responder. Presses, scroll views, switches and text links are
  react-native-gesture-handler gestures, arbitrated natively with the app's own gestures
  ([docs/gestures.md](docs/gestures.md), which also compares it with RN + RNGH + Reanimated).
- `registerApp(appKey, App)` installs `RN$AppRegistry` / `RN$stopSurface`, the globals native
  calls to start and stop surfaces (`AppRegistryBinding.cpp`), replacing React's `AppRegistry`.

The tests in `packages/core/test/render.test.tsx` cover these behaviors: a tap clones exactly
the changed path, sibling subtrees are shared by pointer, same-tick writes produce one commit,
`For` and `Show` work, and an async refetch keeps the old tree until it settles, then commits once.

## Findings so far

- **RN 0.88 binding:** clone calls accept children as a plain array, and `createChildSet` /
  `appendChildToSet` are deprecated. A rebuilt parent costs one JSI call, not 1 + N.
- **Colors:** Fabric parses color strings natively only behind `enableNativeCSSParsing`, so
  JS converts them with `@react-native/normalize-colors` (React-free). C++ reads the int as
  int64 and masks it, so the renderer sends signed ARGB on both platforms.
- **React must never load (React + Solid surfaces are a non-goal):** `registerEventHandler`
  keeps a single callback, and `ReactFabric` registers its own as soon as it loads. RN's
  default environment setup (run before the entry module) installs React's `AppRegistry`
  and, in dev, LogBox, which renders a React surface on the first error. So the app needs its
  own environment setup that keeps RN's polyfills but skips `AppRegistry`, LogBox and React
  DevTools. `registerApp` overwrites `RN$AppRegistry` for the same reason.
- **Text node churn (patched locally):** `@solidjs/universal`'s `normalize` creates new text
  nodes for every string in a mixed children array on each update, so `<Text>Count: {n()}</Text>`
  recreated both raw texts instead of updating one prop. `@solidjs/web` reuses them. We vendor
  the universal renderer (`packages/renderer/src/vendor`) with text reuse in the apply phase,
  so held transitions don't show new text early. Vendored rather than a pnpm patch so the fix
  ships with the package. TODO: upstream it and drop the vendor copy.
- **Solid 2.0 shipped** (2.0.4) since the architecture notes were written: `For` passes the
  item as a value in keyed mode (the notes' sketch calls `contact()`). The universal renderer
  moved to `@solidjs/universal`, and renderers now own their JSX types.

## Device status (end of M1)

- **Android emulator:** the example app runs (debug and release), and every check in
  [docs/device-bringup.md](docs/device-bringup.md) passes. iOS and physical devices are untested.
- **One mount per task (architecture §9.2):** holds natively, and since M2's first step JS also
  commits once per task. The renderer's C++ module (`packages/renderer/cpp`) runs the commit
  in RN's "update the rendering" step, after the task's microtasks; see device-bringup.md,
  step 5. Apps get the module through React Native's autolinking, with no native setup of
  their own: verified on Android; the iOS podspec is written but unbuilt.
- **Baseline for M2:** `pnpm bench` measures update and startup costs on a connected device or
  emulator; M1's emulator numbers are in [docs/benchmark.md](docs/benchmark.md).
