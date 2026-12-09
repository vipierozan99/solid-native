# Developer experience

Fast refresh, the error overlay, owners and module scope, new apps, libraries and Expo. Built and
checked on the Android emulator; iOS isn't built. Debugging with DevTools: docs/devtools.md.

## Fast refresh

Saving a file in a debug build updates the running app in place. It isn't reloaded. The
renderer provides this (`packages/renderer/src/refresh.ts`, installed by `setup.ts` in dev).
No Babel plugin or app config is needed.

**How.** Metro's module system already drives React Refresh through a runtime object it finds
at `global.__ReactRefresh`. We put a Solid one there:
- After each module runs, Metro calls `register(export, id)` for each of its exports. We record
  each component's latest function under its id: its *family*.
- On an edit, Metro asks `isLikelyComponentType` whether the edited module exports only
  components (capitalized functions). If it does, the module can be swapped in place. If not,
  Metro re-runs its importers, up to the nearest module that does qualify. If none does, Metro
  asks for a full reload (`performFullRefresh`, which calls `DevSettings.reload`).
- After re-running the modules, Metro calls `performReactRefresh`. We bump the version of every
  family that got a new function.

The renderer's `createComponent`, which compiled JSX calls for `<Comp />`, renders a component
that has a family through a memo that reads the family's version. When the version is bumped,
that memo renders the new function in place of the old subtree. This works for components
imported by modules that weren't re-run, because the lookup goes through the function
those modules hold to its family. In release builds the check is a single boolean.

**What's kept.** Everything above the edited component: its parents' signals, the screen
you're on, native state such as scroll positions outside it. The edited component's own
signals and native views start over.

**Checked on the emulator** (debug build, `pnpm --filter solid-native-example start`):
- Editing `ListDemo.tsx` updated its title in place, with no reload.
- After opening it from the playground menu, an edit kept the menu's state: the demo stayed
  open.
- Editing `App.tsx`, which also exports `styles`, re-ran it, `Playground.tsx` and `Root.tsx`,
  and re-rendered from the root: the menu came back, with no reload.
- `packages/core/test/refresh.test.tsx` covers the swap: the parent doesn't run again, and its
  other children keep their views.

**Limits.**
- `register` runs as every module loads, solid-js's own included, so it must not call Solid. A
  family's signal is created when the family first renders.
- A module that exports anything besides components (constants, styles, hooks) re-renders
  from the nearest importer that qualifies, often the root. Keep shared values in their own
  modules to keep edits local.
- Modules that weren't re-run keep the values they imported from an edited non-component
  module until they run again.
- A component kept outside JSX (stored in a variable and called directly, as a function)
  isn't swapped.

## Error overlay

In a debug build, errors are drawn over the app instead of going only to logcat. RN's LogBox
is a React surface, so the renderer stubs it out and draws its own overlay. Without one, compile
errors and uncaught errors were dropped silently, and a component that threw halted Solid with
the screen frozen as it was.

**What it shows.**
- **Compile errors:** Metro's syntax and resolution errors on save, with its code frame. The
  HMR client throws them to RN's exception handler.
- **Uncaught errors:** from event handlers, timers and promises, as RN's exception handler
  reports them.
- **Render errors:** a component that throws while rendering.

**How.**
- `packages/renderer/src/logbox-stub.ts` stands in for LogBox. RN calls its `addException`
  for compile and uncaught errors; it sends them to a small store, `dev-errors.ts`.
- In dev, the renderer puts an `Errored` boundary around the root and around each
  hot-refreshed component (`devBoundary` in `refresh.ts`). A render error blanks that part of
  the app and goes to the same store. Without the boundary, Solid halts its reactive system.
  Metro registers every module's exports, so `Text` and `View` get these boundaries too. Under
  an app's own `<Errored>`, a dev boundary passes the error up to it, so the app's fallback
  shows, as in a release build. It finds the app's boundary from Solid's owner path.
- `DevOverlay` (`packages/core/src/dev-overlay.tsx`) draws the store's errors, newest first.
  It has a header for the kind and the message, the details and a shortened stack, and
  ‹ › / Dismiss / Reload buttons. Core registers it with `setDevOverlay`. The surface renders
  it next to the app, reading it after the app has rendered: Metro's inline requires load core
  only when the app first uses it.
- **Recovery:** when Metro applies the next edit, the HMR client calls `LogBox.clearAllLogs()`.
  That clears the store and, 50 ms later (after Metro's refresh, 30 ms after the edited
  modules run), retries the boundaries that caught errors. Saving the fix closes the overlay
  and renders the app again, without a reload.
- The store notifies the overlay in a microtask: errors are reported from inside Solid's
  computations, where the overlay can't write its signals.

**Stacks.** An error first shows its raw stack, then its stack mapped to source:
- The store posts the frames to Metro's `/symbolicate` (RN's `symbolicateStackTrace`, which
  `setup.ts` installs in dev), as LogBox does. Metro returns source positions and a code frame:
  the source around the first frame that isn't collapsed.
- `@vipierozan99/solid-native-metro-config` collapses framework frames: anything under `node_modules`, and
  every Solid Native package wherever it lives (`packages/*` in this repo; the nearest
  `package.json` with a name says which package a file is in). So the code frame
  and the stack start at the app's code. "Show N framework frames" lists the rest.
- Paths are shown relative to the project root: what precedes `node_modules` in a framework
  frame's path. A stack with none (a timer's callback) gets it from one frame of the store's own
  code, sent along and dropped from the result.
- Without Metro (a release-like bundle loaded from the APK), the raw stack stays.

**Checked on the emulator:**
- A syntax error in `ListDemo.tsx` showed as "Compile error" with Metro's code frame. Saving
  the fix closed the overlay.
- In an app made by `create-solid-native`: a throw on `App`'s first line showed `src/App.tsx`'s
  code frame and `App (src/App.tsx:10:41)`, with 48 framework frames folded. A throw in a
  `setTimeout` from a tap handler showed as "Uncaught error" with its code frame. The first case
  needs the surface to load `@vipierozan99/solid-native-core` itself (`surface.ts`): the app threw before it
  loaded core, which registers the overlay.
- A throw in `ListDemo`'s body showed as "Render error" with its stack, and Solid didn't halt.
  Saving the fix rendered the screen again.

`packages/core/test/dev-overlay.test.tsx` covers render errors and their recovery, compile
errors, and Dismiss.

**Not done.**
- Console errors and warnings aren't collected (`addLog` and `addConsoleLog` do nothing), nor are
  Solid's and Solid Native's diagnostics: warnings are read in the Console and RN DevTools, not
  over the app (docs/diagnostics.md, "Where they show").
- Release builds have no overlay. The renderer adds no boundaries there; the template's
  `CrashScreen` catches render errors (see "New app"). Uncaught errors (event handlers, timers,
  promises) go to RN's native handler, which closes the app, as in any React Native app.

## Owners

Solid ties what a component creates (memos, effects, cleanups, context lookups) to an owner,
the component, and disposes it with the component. JavaScript can't carry the owner across an
`await`, so code after one runs with none. Checked with Solid 2.0.4:

| After an `await`, or in a handler or timer | What happens | Whose |
|---|---|---|
| `useContext` | Throws "Context can only be accessed under a reactive root" | Solid |
| `onCleanup` | Never runs; dev warns (`NO_OWNER_CLEANUP`) | Solid |
| `createMemo`, `createEffect` | Work, and are never disposed; no warning | Solid |
| `createUIValue`, `createUIMemo`, `toUI` | Kept on the UI thread until the app exits | Ours, see below |
| `safeAreaInsets()` | The root provider's live insets (it threw, from `useContext`) | Ours, changed |
| `keyboardHeight()`, `keyboardProgress()` | Work (they threw, from `useContext`) | Ours, changed |
| A module's top-level code, first loaded during a render | Ran under that component's owner | Metro, fixed below |

The pattern: create things while the component is created, read what you need before the
`await`, and let Solid 2's async memos do the awaiting. `runWithOwner(getOwner(), ...)`, with
the owner taken before the `await`, restores it for code that must create things after one.

**Module scope.** With Metro's inline requires (on by default in React Native), a module runs
the first time one of its exports is used, often inside a component's body. Its top-level code
then ran under that component's owner: a module-level `createMemo` or UI value was disposed when
that component went away, and stopped updating with no error. On the web, ES modules run before
the app renders, so Solid has no such case. The fix runs every module's factory with no owner:
- `@vipierozan99/solid-native-metro-config` adds a polyfill, `module-owner.js`, that wraps Metro's define
  (`__d`), so each factory runs through `global.__solidNativeRunModule` once it exists.
- The renderer's setup installs that function (`module-scope.ts`): `runWithOwner(null, ...)`,
  which also stops tracking. It holds Solid's `runWithOwner` from the start: loaded lazily, Solid
  would have loaded through the runner and read it from its own half-loaded module (it did: the
  app failed to start with "undefined is not a function").
- `evaluatingModule()` (renderer) says whether a module's top-level code is running.
- Checked on the emulator, release and debug: a module first imported from a component's body
  saw no owner; every playground screen opened without errors; fast refresh applied an edit.
  `packages/renderer/test/module-scope.test.ts` runs the polyfill over a fake define.
- Alternatives: inline requires off (slower startup, and libraries' modules too); a Babel plugin
  wrapping top-level calls of reactive primitives (misses helpers that create them inside).

**UI values with no owner.** A signal with no owner is garbage collected when nothing refers to
it. A UI value lives on the UI thread, in a registry by id, so it needs disposing: with its
owner. Created with no owner, it stays until the app exits. At a module's top level that's what
a global value wants; elsewhere it's a leak, and dev warns once (`disposeWithOwner` in
animated's `core.ts`). A JS-side `FinalizationRegistry` could dispose a value when its handle is
collected, but the UI side would need reference counts first: a UI memo keeps its sources alive
there after JS drops their handles. Not done.

## Coming from React or Solid 1

What trips people up first (Solid 2's own docs have the rest):

- **Components run once.** There's no re-render: state is signals (`createSignal`,
  `createMemo`, `createStore`), read where it's used, in JSX or in a memo. React's hooks and
  React libraries' components don't exist here.
- **Writes are batched until the next flush.** `setCount(2); count()` still gives the old value
  in the same handler; the new one shows after the flush (`flush()` forces it). A handler that
  reads what it just wrote should compute from the updater instead:
  `setTodos((prev) => [...prev, todo])`, and check conditions inside it. The dogfooding todo
  app hit this as a real bug: two quick entries both passed an "is it done?" check made before
  the write.
- **No writes in an owned scope.** Writing a signal in a component's body or a memo is an
  error (`REACTIVE_WRITE_IN_OWNED_SCOPE`): write from event handlers, effects' callbacks, or
  outside a root.
- **`<For>` and `List` take rows differently.** `For` gives the item as a value; `List` as an
  accessor, `item()`, because its slots are recycled (docs/list.md).
- **TextInput has no `value`.** Native owns the text: read it from `onChangeText`, write it with
  the handle's `setText` or `clear` (docs/textinput.md).

## New app

`templates/app` is a starter app: a counter and a box sprung on the UI thread, with an Android
project (no iOS yet). `@vipierozan99/create-solid-native` copies it:

```sh
pnpm create @vipierozan99/solid-native ~/code/my-app --name MyApp --package com.example.myapp
cd ~/code/my-app && pnpm install && pnpm start   # and, in another terminal: pnpm android
```

From a checkout of this repo, `node packages/create-solid-native/index.mjs` takes the same
arguments.

`--name` defaults to the folder's name in PascalCase, `--package` to `com.<name>`. It renames
the app, its Android application id and its Kotlin package.

**Where the packages come from.**
- **From npm** (the CLI installed by `pnpm create`): the app depends on the packages of the
  CLI's own version, all published together. Its prepack copies `templates/` into it.
- **From a checkout, in this repo** (`apps/<dir>`): the app uses the workspace packages, like
  the example. Run `pnpm install` at the root.
- **From a checkout, anywhere else:** the CLI packs the packages from the checkout into the
  app's `vendor/` and depends on the tarballs (`file:./vendor/…tgz`), so the app runs the
  checkout's code, published or not (the Expo CI job builds one this way).
  `link:`s don't work: Metro doesn't follow them out of the app, and they bring the repo's
  solid-js as a second copy. The app gets its own node_modules in pnpm's hoisted layout, which
  the Gradle paths assume (`nodeLinker: hoisted` in `pnpm-workspace.yaml` for pnpm 11,
  `node-linker=hoisted` in `.npmrc` for older ones), whichever way it got its packages. To take
  a checkout's newer packages, run the CLI again in a scratch folder, copy its `vendor/`, and
  reinstall without the lockfile: pnpm keeps a `file:` tarball it has seen under the same
  version.

**The config it uses.** Two packages hold what the example's configs used to:
- `@vipierozan99/solid-native-metro-config`: `withSolidNative(config, { root?, devtools? })` runs the renderer's setup
  before the entry instead of RN's InitializeCore, resolves LogBox to the renderer's stub, and
  gives libraries a React-free `react-native` (see "Libraries" below). `root` is for a monorepo; `devtools: false` leaves RN DevTools as RN
  ships it, without the Elements tab (docs/devtools.md).
- `@vipierozan99/solid-native-babel-preset`: RN's preset without its React JSX transforms, Solid's JSX
  compiler (universal, targeting `@vipierozan99/solid-native-renderer`) for the app's files and the
  Solid Native packages' (they ship TypeScript source), `process.env.EXPO_OS` inlined, the
  worklet plugins (core's, then `react-native-worklets/plugin`), and `static-styles.cjs`, which
  makes a `StyleSheet.create` sheet's styles static in JSX (docs/styling.md).

**Lint.** `npm run lint` runs ESLint with `eslint-plugin-solid`'s Solid 2 config
(`eslint.config.mjs`). It catches the mistakes that fail silently in Solid: destructured props,
early returns in components, and signals or props read once outside JSX or a tracked scope.
Off: the plugin's web-only rules (CSS names and units in `style`, HTML nesting). `toUI` counts
as a tracked scope. On the example app it gives 59 warnings and no errors: launch arguments
read once on purpose, and one-shot timers started from props.

**Tests.** `npm test` runs Vitest with `@vipierozan99/solid-native-testing`: one test to start from,
`test/App.test.tsx` (docs/testing.md, "Testing an app").

**Render errors in release.** `App.tsx` wraps the app in `CrashScreen`: in release builds an
`Errored` whose fallback logs the error and offers "Try again" (Errored's `reset`). In dev it
renders the app bare, so the overlay keeps getting render errors: under an app's own `Errored`,
the renderer's dev boundaries hand errors to it instead (see "Error overlay"). Checked in a
release build: a component that threw once showed the fallback and logged the error; "Try
again" rendered it. Alternatives considered: a default boundary in the renderer (an opinionated
screen in a library, and it would hide crashes from crash reporters that count them), and an
`Errored` in dev too (the fallback would replace the overlay's message and code frame).

**Checked on the emulator** (debug, x86_64): an app created in a folder outside the repo
installed, built and ran. A tap sprang the box, an edit to `App.tsx` applied without a reload, a
throw in `App` showed the overlay, and saving the fix rendered the app again.

**Not done.** iOS. On Expo:
"Expo" below.

## Libraries

RN libraries import the `react-native` package for its imperative APIs (`Platform`,
`NativeModules`, `TurboModuleRegistry`, `NativeEventEmitter`, …). Its index can load all of RN,
so Metro bundles all of it: React, its renderer, and RN's components, whose JSX our Babel setup
doesn't compile (Hermes then rejects the bundle). `@vipierozan99/solid-native-metro-config` resolves
`react-native` (and `react-native/unstable-internals-do-not-use`), imported from anywhere but RN
itself, to `react-native-without-react.js`: the index's APIs that don't need React. A React
API (`View`, `Image` as a component, `findNodeHandle`, `requireNativeComponent`) reads as
undefined there. It also resolves a library's load of RN's environment setup
(`react-native/setup-env`, InitializeCore) to the renderer's, which has already run.

`pnpm check:bundle` keeps it React-free. Metro bundles every API it lists, used or not: 62 KB
more in the example's release bundle than the worklets-only shim it replaced.

### Native views from libraries

A library's native view is a Fabric component: the app links its native code (autolinking),
and JS creates it by name. Its React wrapper can't be used (it's React), but the view can,
with `nativeComponent` from `@vipierozan99/solid-native-core`:

```tsx
const Blur = nativeComponent<{ blurAmount?: number; overlayColor?: string; onBlurEnd?: () => void }>(
  "BlurView", // the name its spec gives codegenNativeComponent
  { colors: ["overlayColor"] },
);
<Blur blurAmount={10} overlayColor="#0003" style={{ flex: 1 }} onBlurEnd={() => {}} />
```

What the wrapper did, the app does: read the library's spec (`*NativeComponent.ts`) for the
name and props, list the props typed `ColorValue` in `colors` (style colors convert anyway),
and `bubblingEvents` for events the spec types `BubblingEventHandler` (others are direct:
native's `topFoo` calls `onFoo`). A `ref` gets the host node: `node.dispatchCommand(name, args)`
for the spec's commands, `node.measure` for layout. Whatever else the wrapper does in JS
(defaults, a composition of several views, state) is the app's to redo, as
`@vipierozan99/solid-native-navigation` does for react-native-screens (docs/navigation.md). An Expo
module's view has its own helper, `requireNativeView` ("Expo" below).

## Expo

An app can use Expo's tooling, and Expo's modules whose JS API is imperative (no components, no
hooks). Checked on the emulator with Expo SDK 58, which pins RN 0.88.1 and React 19.3.0 like this
repo: an app made by `create-solid-native`, with `expo prebuild` in place of `android/`.

**New app.** `pnpm create @vipierozan99/solid-native <dir> --expo` (or the checkout's
`node packages/create-solid-native/index.mjs <dir> --expo`, outside this repo, since Expo would
otherwise be installed into the workspace), then in the app `pnpm install`,
`pnpm prebuild` (`expo prebuild -p android`: makes `android/`) and `pnpm android`. It's
`templates/app` without `android/`, with `templates/expo` over it:
- `expo@~58.1.1` and `@vipierozan99/solid-native-expo` added, from npm or `vendor/` like the other packages;
  RN's CLI removed. `@vipierozan99/solid-native-expo` uses the app's `expo` without declaring it as a peer
  (pnpm would install Expo into this workspace).
- `app.json`: an `expo` object with the name, slug, `android.package`, and
  `"plugins": ["@vipierozan99/solid-native-expo"]`.
- `metro.config.js`: `withSolidNative(getDefaultConfig(__dirname))` with `getDefaultConfig`
  from `expo/metro-config`. Expo's dev host asks Metro for `.expo/.virtual-metro-entry`, which
  only Expo's config serves.
- `index.js`: `import '@vipierozan99/solid-native-expo/runtime'` after the renderer's setup, and
  `registerApp('main', App)`: Expo's `MainActivity` runs "main".
- Scripts set `EXPO_NO_TYPESCRIPT_SETUP=1`, which stops `expo start` from asking for
  `@types/react`. `android/`, `ios/` and `.expo/` are git-ignored: prebuild makes them.

An existing app made without `--expo` can make the same changes by hand.

**CI** (`.github/workflows/expo.yml`) makes an app with `--expo` outside the checkout, as a
user would. When the packages or templates it's made from change, it runs prebuild, checks the
plugin's lines in `MainApplication.kt`, and makes Expo's release bundle, which fails on any
Metro warning. A Gradle build of the app, much longer, runs weekly, by hand, and when a change
moves the Expo, RN or React version.

**`@vipierozan99/solid-native-expo`.**
- The config plugin (`app.plugin.js`) edits the generated `MainApplication.kt` as
  `templates/app` has it by hand: the two feature-flag overrides core's UI-thread layer needs,
  and core's package first among the app's packages
  (`SolidCorePackage.first(PackageList(this).packages)`, so `<TextInput>` is core's input;
  docs/textinput.md, "Installing it"). Running prebuild again doesn't add them twice. Expo's autolinking finds our
  native modules on its own: they declare them in `react-native.config.js` (Expo reads `.js`
  and `.ts`, not `.cjs`).
- `runtime` loads Expo's web globals (`URL`, `TextDecoderStream`, `structuredClone`,
  `expo/fetch`, …) from `expo/build/winter`, without the `expo` package's entry, which sets up
  React's `AppRegistry`.

**Reusable, checked:**
- `expo prebuild` with Expo's default template, its config plugins, and its autolinking. The
  build includes Expo's native modules core.
- `expo start` (Metro, HMR, fast refresh) and Expo's release bundling (`export:embed`). The dev
  overlay shows Expo's compile errors: its HMR client reports them as an `HMRMetroBuildError`,
  which the LogBox stub takes. It clears them when a new build starts, since Expo's client
  clears the logs only for an update that changes modules, and saving a fix that restores the
  last good file sends none.
- `expo-constants`, `expo-file-system` (write, then read back), `expo-keep-awake`: in a debug
  build and in a release build (R8 on, as Expo's template sets it).
- Bundles: dev 2.8 MB, release 2.4 MB unminified (747 KB minified without Expo's modules).
  React's renderer stays out. React's core package comes in with `expo-modules-core`, whose
  hooks and native-view adapter import it; nothing calls it.

**Native views** (`@vipierozan99/solid-native-expo/views`): `requireNativeView(moduleName, viewName?)` is
a Solid component over an Expo module's native view, as `requireNativeView` from
`expo-modules-core` is for React. It names the Fabric component as Expo registers it
(`ViewManagerAdapter_<module>[_<view>][_<app id>]`), takes the view's events from Expo's view
config, sends a `SharedObject` prop by its id, and gives `ref` a handle with the view's functions
(`AsyncFunction`s in its definition), which Expo resolves from the handle's `nativeTag`. The
module's React wrapper may convert props in JS first; an app using the view does that itself
(read the wrapper). Checked on the emulator:
- `expo-linear-gradient`'s view: colors (ints), start and end points.
- `expo-image`'s view: a network source with `onLoad` and its payload, a `SharedRef` image from
  the module's `loadAsync` as `source`, and the view functions `stopAnimating` and
  `startAnimating`.

```tsx
import { requireNativeView } from "@vipierozan99/solid-native-expo/views";
const Image = requireNativeView<{ source: unknown; contentFit?: string; onLoad?: (e) => void }, { startAnimating(): Promise<void> }>("ExpoImage");
<Image source={[{ uri, width: 300, height: 200 }]} contentFit="cover" onLoad={…} ref={(image) => image.startAnimating()} />
```

**Not reusable without more work:**
- Modules whose JS API is a React component or a hook (`expo-image`'s `Image` and `useImage`,
  `expo-camera`'s `CameraView`, `expo-video`, `expo-blur`, `useFonts`, `usePermissions`): their
  native views work through `requireNativeView` and their functions through the module, but the
  convenience their React code adds (source resolution, defaults, hooks) is the app's to redo,
  or a Solid wrapper package's.
- `expo-router`, which is React.
- Expo Go, whose binary doesn't have our native modules. A development build (`expo run:android`,
  or `expo-dev-client`) does; `expo-dev-client` wasn't tried.
- `registerRootComponent` and the `expo` package's entry (React's `AppRegistry`).
- EAS Build wasn't tried; it runs the same prebuild and Gradle.
- iOS. `--expo` apps prebuild Android only (`-p android`), and the config plugin only edits
  `MainApplication.kt`. On iOS the same two feature flags would go in the generated
  `AppDelegate` (an `ios.appDelegate` mod), which is possible; nothing here can check it.
