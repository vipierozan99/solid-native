# Plan: the UI-thread layer moves into core

From the TextInput work (2026-12-09, docs/textinput.md, "Owning the edit"). Core's components
need the UI thread: `TextInput`'s controller decides each edit there, before it applies, and any
`on<Event>UI` prop (`onScrollUI`) runs there. That layer lives in
`@vipierozan99/solid-native-animated` today, together with animation itself, so core reaches it
through a seam in the renderer and works only if the app happened to install animated. This
plan moves the layer into core, which then requires `react-native-worklets`, and leaves animated
with UI values and animation.

**Status: done** (steps 1 to 6, 2026-12-09). Unit tests and the e2e suite pass on Android.

## Why

The package graph today:

```
renderer ── seam (UIPropsHandler: thread, event, isUIValue, update)
   ▲
core ┄┄┄┄┄> animated      core's TextInput and on…UI props work only if animated filled the seam
   ▲            │
   └────────────┘          animated peers on core: a cycle
```

What that costs:

- **Two behaviors for one component.** Without animated, `TextInput`'s controller runs on JS, a
  frame late, and corrects with a command (`SN_TEXT_INPUT_CONTROL_ON_JS`), `applied` is a guess,
  and `on<Event>UI` props do nothing. Tests and docs cover both.
- **A bridge across packages.** Core's Kotlin (`SolidTextInputs`) and the C++ that calls it
  (animated's `SolidUIModule.cpp`, `TextInputs`) ship apart, so each side guards against the
  other missing: `available()` looks core's class up by name, `decide` catches
  `UnsatisfiedLinkError`, and `editsOwned` tells the UI side whether native decides edits.
- **The Babel plugin for `on<Event>UI` props is animated's**, and so `@vipierozan99/solid-native-babel-preset`
  peers on animated to make core's `onChangeUI` a worklet.

## The target

```
renderer                      pure JS; the seam stays, for UI values
   ▲
core ──requires──> react-native-worklets
   │   the UI-thread layer: the runtime (runSync, runAsync), the native module (targets, the
   │   applier: commits through RN's AnimationBackend, on<Event>UI events, measure, commands,
   │   text inputs, decide), the JS ops queue, on<Event>UI props, the Babel plugin for them
   ▲
animated                      UI values, memos, bindings, animations, colors, transitions
   ▲                          (LayoutAnimator), refs and scroll offsets, the keyboard
svg, skia, navigation, bottom-sheet, testing
```

One direction only. Core needs no other package of ours but the renderer and gestures, as now.

### What goes where

| Piece | Today | After |
|---|---|---|
| Worklets setup: runtime holder, dispatcher, `runSync`/`runAsync`, `isWorklet` | animated `native.ts` | core `src/ui/bridge.ts` |
| Targets (a committed node's native handle) | animated `native.ts`, C++ `Target` | core |
| The JS ops queue: delivered after the commit of the task that made them; ops waiting for a node's first commit | animated `core.ts` | core `src/ui/queue.ts`, open to other packages' ops |
| `on<Event>UI` props, ref listeners' plumbing (`listen`, `consume`, `jsHandlerChanged`) | animated `core.ts` | core `src/ui/events.ts` |
| The UI-runtime host (`__solidUI`): event handlers by node, `dispatchNative`, `decide`, text writes, `composing`, `relayout`, `measure`, `command`, `apply`/`collect` | animated `graph.ts`, one object with the value graph | core `src/ui/host.ts`; the value graph registers on it |
| The applier and the text bridge (C++) | animated `cpp/SolidUIModule.cpp` | core `cpp/SolidCoreModule.cpp`, a C++ TurboModule `SolidCore` |
| `assertWorklet`, owner cleanup for what lives on the UI thread | animated `core.ts` | core (animated uses them) |
| UI values, memos, effects, watchers, bindings, animations, colors | animated | animated, on core's queue and host |
| `progress` (a UI value driving a layout transition) | the applier | animated's module (it's LayoutAnimator's) |
| Layout transitions (LayoutAnimator, `setTransition`, shared transitions) | animated `SolidUI` module | stays |
| `createUIRef`, `createScrollOffset`, `measure`, `scrollTo`, `dispatchCommand` | animated | stays, on core's events and host |
| The Babel plugin: `on<Event>UI` props are worklets | animated `babel.cjs` | core `babel.cjs`; animated's names (`createUIMemo`, ...) stay recognized there |
| The in-runtime fake for tests (applier, bridge) | animated `testing.ts` | core `src/testing.ts`; animated's adds the value graph |

### Native packaging

Core already autolinks an Android library (`SolidCorePackage`). Autolinking allows a package
with a library to declare a C++ module too (`cxxModuleCMakeListsPath`, `cxxModuleHeaderName`,
relative to `sourceDir`): the app adds its CMake project and registers it by its header's class.
Unlike the renderer's and animated's pure C++ modules, its codegen runs in core's own Gradle
build (`com.facebook.react` applied there), not the app's.

As built: the spec is `specs/NativeSolidCore.ts` (`codegenConfig` `SolidCoreSpec`), the module
`cpp/SolidCoreModule.*` on the generated `NativeSolidCoreCxxSpec`. A hand-written TurboModule
with no codegen was tried first: autolinking adds its CMake project, but registers a C++ module
only for a package with a codegen library (`libraryName`), so `SolidCore` was never found.

### TextInput, after

- On Android the edit is always owned: no `UnsatisfiedLinkError`, and `available()` is per
  platform at compile time. The C++ that calls `SolidTextInputs` ships with it. `editsOwned`
  stays as the platform's answer (true on Android), for the iOS path. Until the applier
  registers `decideNative` (the UI runtime's first use), `SolidTextInputs.decide` applies edits
  as they come (`decideReady`).
- The no-UI-runtime path goes: `SN_TEXT_INPUT_CONTROL_ON_JS`, the controller run on JS, the guess
  for `applied`.
- The path where the controller corrects after the edit stays for iOS only (not built; see iOS).
- **A dev check for the package order.** RN looks a view manager up in the first package that
  has it, and RN's own package comes first in `PackageList`; core's must come before it, or
  `<TextInput>` is RN's field and nothing decides its edits. On Android, a `TextInput` that
  mounts as anything but core's `SolidEditText` throws in dev, with the line to put in
  `MainApplication`. The app template has the line, and the Expo plugin adds it.
  As built: `SolidCorePackage.first(PackageList(this).packages)`. The UI side asks native at
  the input's first change (`inputKind`); for RN's own input the controller corrects after the
  edit, as on iOS, and JS's `onChange` throws once in dev with the fix.

## Steps

Each step ends with unit tests (`pnpm test`), typecheck, and from step 3 the Android build and
the full e2e suite on the emulator, then a commit.

1. **Split inside animated.** The value graph becomes an extension of a host (events, text,
   measure, apply) on the UI runtime; the queue takes ops from either side; files split along
   the line above. No package changes yet.
2. **Move the JS layer to core.** `src/ui/` in core, which now requires `react-native-worklets`;
   animated imports it. The renderer's seam keeps `isUIValue` and `update` for animated; core
   sets `thread` and `event` itself. The testing fake moves with it.
3. **Move the native module to core.** `cpp/` with `SolidCoreModule`, the spec, CMake, codegen in
   core's Gradle build, autolinking config. Animated's module keeps the transitions and gains
   `progress` (`createProgress()`, a host object for the UI runtime).
4. **Delete the fallbacks.** `available()`, `editsOwned`, `UnsatisfiedLinkError`,
   `SN_TEXT_INPUT_CONTROL_ON_JS` and the JS-side controller path; peers flipped (core requires
   worklets, animated requires core, the Babel preset requires core). The Babel plugin moves to
   `@vipierozan99/solid-native-core/babel`, and the testing package always installs core's
   test layer.
5. **The setup check, the template, the Expo plugin.**
6. **Docs.** architecture.md, animated.md, textinput.md, dx.md, testing.md: where things live now.

## iOS

Not built, and not part of this (CLAUDE.md). What moving makes necessary there:

- Core needs a podspec that builds `cpp/`, and codegen's `modulesProvider` for `SolidCore`, as the
  renderer and animated have (`SolidNative.podspec`, `ios/SolidNativeModuleProvider`). Until then,
  an iOS build has animated's module without the applier it used to carry.
- Owning the edit is possible on iOS: UIKit asks a text field's delegate before each edit
  (`textField:shouldChangeCharactersInRange:replacementString:`, `textView:shouldChangeTextInRange:`),
  which RN's iOS input forwards. That's where `decide` would go, with the edit and a source.
