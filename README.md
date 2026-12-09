# Solid Native

A native layer for Solid 2.0 on React Native's bridgeless architecture (Fabric, JSI), RN 0.88.1.
Solid renders through Fabric with no React in the app.

**Status:** Android only, checked on the emulator. iOS has never been built. Version 0.0.1 is
on npm as `@vipierozan99/solid-native-*`, with
`pnpm create @vipierozan99/solid-native <dir>` for a new app (docs/dx.md, "New app"). docs/parity.md has where each feature stands against React Native + Expo, and what to do
next.

What works on Android: the renderer (one commit per task, even with React or faster on the
benchmark), core components and RN's imperative APIs, UI-thread values and animations,
entering/exiting/layout/shared transitions, gestures on react-native-gesture-handler, a
`TextInput` that formats on the UI thread, a recycling `List` and `SectionList`, a native stack,
native tabs and a drawer with deep links, SVG and Skia, a bottom sheet, unit tests for apps, Expo's
tooling and modules, fast refresh, an error overlay, and RN DevTools with an Elements tab.

## Docs

The docs site, with an API reference generated from the packages, is at
https://vipierozan99.github.io/solid-native/ (built from `docs/` by `apps/docs`; `pnpm docs:dev` serves it
locally). The same pages, in the repo:

| Doc | What it covers |
|---|---|
| [architecture.md](docs/architecture.md) | Design, decisions, risks, milestones, renderer notes |
| [parity.md](docs/parity.md) | Feature by feature against RN, Expo, RNGH, Reanimated; what to do next |
| [running.md](docs/running.md) | Building and running the example app, troubleshooting |
| [components.md](docs/components.md) | The component kit beyond `View`, `Text`, `Pressable`, `ScrollView` |
| [styling.md](docs/styling.md) | Styles, `StyleSheet`, the environment as signals, RN's imperative APIs, safe areas |
| [gestures.md](docs/gestures.md) | One gesture system on RNGH; presses, scroll views, keyboard taps |
| [animated.md](docs/animated.md) | UI-thread values, animations, the keyboard |
| [transitions.md](docs/transitions.md) | `layout`, `entering`, `exiting`, shared transitions |
| [textinput.md](docs/textinput.md) | Native-owned text, a controller on the UI thread, commands from JS |
| [list.md](docs/list.md) | The recycling `List` and `SectionList` |
| [navigation.md](docs/navigation.md) | Native stack, bottom tabs, drawer, deep links |
| [bottom-sheet.md](docs/bottom-sheet.md) | `@vipierozan99/solid-native-bottom-sheet` on gestures and UI values |
| [svg.md](docs/svg.md) | `@vipierozan99/solid-native-svg` over react-native-svg |
| [skia.md](docs/skia.md) | `@vipierozan99/solid-native-skia` over react-native-skia |
| [dx.md](docs/dx.md) | Fast refresh, error overlay, owners, new apps, libraries, Expo |
| [devtools.md](docs/devtools.md) | Debugging with RN DevTools |
| [testing.md](docs/testing.md) | Unit tests for apps, the repo's test layers, emulator tests |
| [benchmark.md](docs/benchmark.md) | How performance is measured, and the current numbers |

## Layout

| Package | What it is |
|---|---|
| `packages/renderer` (`@vipierozan99/solid-native-renderer`) | Solid universal renderer over `nativeFabricUIManager`: JS host-node mirror, one commit per task, event routing, surface start/stop, JSX types, the C++ `SolidNative` module (commit scheduling, mount pipeline). `./testing` exports `FakeFabric`. |
| `packages/core` (`@vipierozan99/solid-native-core`) | `View`, `Text` (nested text becomes `RCTVirtualText`), `Pressable`, `ScrollView`, `TextInput`, `List`, `SectionList`, `Button`, and the component kit: `Image`, `Switch`, `ActivityIndicator`, `Modal`, `SafeAreaView`, `SafeAreaProvider`, `KeyboardAvoidingView`, `StatusBar`, `RefreshControl`, `Keyboard` ([docs/components.md](docs/components.md)); `StyleSheet`, `PlatformColor`, RN's style types, the environment as signals, and RN's imperative APIs, `AccessibilityInfo` and `Clipboard` among them ([docs/styling.md](docs/styling.md)). |
| `packages/animated` (`@vipierozan99/solid-native-animated`) | UI-thread values: `createUIValue`, `createUIMemo`, `toUI`, `toJS`, UI values in style props, `withTiming`/`withSpring`/`withDecay`/`withDelay`/`withSequence`/`withRepeat`, `on<Event>UI` handlers, the keyboard as UI values, and transitions. Graph on the worklets UI runtime, C++ module over RN's AnimationBackend. `./babel` rejects JS signals in worklets; `./testing` runs the graph in Node. |
| `packages/gestures` (`@vipierozan99/solid-native-gestures`) | Gestures on react-native-gesture-handler 3.5's native recognizers: `create<Kind>Gesture`, relations, composition, `GestureDetector`, a root view and gesture host around every surface. Core's `Pressable`, `ScrollView`, `<Text onPress>` and `Switch` are gestures in it. `./testing` exports `FakeGestureHandler`. |
| `packages/navigation` (`@vipierozan99/solid-native-navigation`) | A native stack and native bottom tabs on react-native-screens, a drawer (`./drawer`) on gestures, deep links. |
| `packages/bottom-sheet` (`@vipierozan99/solid-native-bottom-sheet`) | A bottom sheet on gestures and UI values ([docs/bottom-sheet.md](docs/bottom-sheet.md)). |
| `packages/svg`, `packages/skia` (`@vipierozan99/solid-native-svg`, `@vipierozan99/solid-native-skia`) | Solid components over react-native-svg's and react-native-skia's native views. |
| `packages/testing` (`@vipierozan99/solid-native-testing`) | Unit tests for apps: a Vitest plugin (`./vitest`) and a Testing Library API ([docs/testing.md](docs/testing.md)). |
| `packages/expo` (`@vipierozan99/solid-native-expo`) | Expo's runtime without React, a config plugin for `expo prebuild`, and Expo modules' views as Solid components. |
| `packages/metro-config`, `packages/babel-preset`, `packages/create-solid-native` | `withSolidNative(config)` for Metro, the Babel preset (Solid's JSX, worklets, static styles), and the app template's generator. |
| `templates/app` | The starter app `create-solid-native` copies. |
| `apps/example` | Bare RN 0.88.1 app on a React-free startup. Opens on a playground menu with a demo of each feature and the device checks and benchmarks. `--es screen <id>` opens a screen directly. |

JSX is compiled by `@solidjs/babel-plugin` with `generate: "universal"` and
`moduleName: "@vipierozan99/solid-native-renderer"`, in Metro (`@vipierozan99/solid-native-babel-preset`) and in the tests
(`vitest.config.ts`).

## Commands

```bash
pnpm install
pnpm test          # vitest, against FakeFabric and FakeGestureHandler
pnpm typecheck
pnpm check:bundle  # bundles the example, fails if React gets in
pnpm test:cpp      # the mount pipeline's C++ tests (here; --device on the emulator)
pnpm bench         # the renderer benchmark (docs/benchmark.md)
pnpm docs:dev      # the docs site on localhost (Astro needs Node >= 22.23.4)
```

## Publishing

Every package in `packages/` is published, all at one version: an app made by
`@vipierozan99/create-solid-native` depends on the packages of the CLI's own version. To release,
set the same `version` in each `packages/*/package.json`, commit, then, logged in to npm:

```bash
pnpm release --dry-run   # what would go out, in order
pnpm release             # publishes, checks, and tags v<version> (scripts/release.mjs)
```

It publishes the libraries in dependency order and the scaffolder last, so `pnpm create` can't
find a scaffolder whose packages aren't out yet. Then it waits until every tarball downloads
(the registry's metadata is ahead of its CDN), makes an app from npm and runs its install, test
and `tsc`, and tags the commit. `pnpm release --check <version>` runs those checks alone.
Nothing is pushed: push the tag yourself.

## Running the example app

Start Metro first, then build, in two terminals:

```bash
pnpm --filter solid-native-example start     # 1. Metro; keep it running
pnpm --filter solid-native-example android   # 2. build a debug APK, install, open
```

The `android` script passes `--no-packager`, so it doesn't start Metro itself: without Metro, the
app opens on an error screen. Without the flag, the CLI tries to open Metro in a new terminal
window when nothing answers on port 8081. On Linux it usually finds no terminal app, so it runs
Metro inside its own process and waits on it forever: Gradle never starts and the command looks
stuck.

More, including troubleshooting: [docs/running.md](docs/running.md).
