# Developer experience

Fast refresh, the error overlay, owners and module scope, new apps, libraries and Expo, on
Android; iOS isn't built. Debugging with DevTools: docs/devtools.md.

## Fast refresh

Saving a file in a debug build updates the running app in place, without a reload. The renderer
provides it (`packages/renderer/src/refresh.ts`); no Babel plugin or app config is needed.

**How it works.** Metro's module system drives React Refresh through a runtime object at
`global.__ReactRefresh`; the renderer puts a Solid one there.
- As each module runs, Metro registers its exports. The runtime records each component's latest
  function under its id: its *family*.
- On an edit, Metro swaps a module in place if it exports only components (capitalized
  functions). Otherwise it re-runs the module's importers, up to the nearest one that does; if
  none does, it reloads the app.
- After the swap, the runtime bumps the version of every family that got a new function. Compiled
  JSX renders a component through a memo that reads its family's version, so a bump renders the
  new function in place of the old subtree, even inside modules that weren't re-run.

**What's kept.** Everything above the edited component: its parents' signals, the screen you're
on, native state outside it. The edited component's own signals and views start over.

**Gotchas.**
- A module that exports anything besides components (constants, styles, hooks) re-renders from
  the nearest qualifying importer, often the root. Keep shared values in their own modules.
- Modules that weren't re-run keep values they imported from an edited non-component module until
  they run again.
- A component called as a plain function, not through JSX, isn't swapped.

## Error overlay

In a debug build, errors are drawn over the app. RN's LogBox is a React surface, so the renderer
stubs it and draws its own overlay (`packages/core/src/dev-overlay.tsx`).

It shows Metro's **compile errors** on save, with the code frame; **uncaught errors** from
handlers, timers and promises; and **render errors**. Each error shows its raw stack, then the
stack mapped to source through Metro's `/symbolicate`. Framework frames (`node_modules` and every
Solid Native package) are collapsed, so the code frame and the stack start at your code. Use ‹ ›
to page through errors; Dismiss and Reload are there too. An app that throws before it first uses
core still gets the overlay: the surface loads core itself.

**Render errors.** In dev, the renderer puts an `Errored` boundary around the root and around each
hot-refreshed component. A render error blanks that part of the app and goes to the overlay;
without the boundary, Solid would halt its reactive system. Under an app's own `<Errored>`, the
dev boundary passes the error up to it, so the app's fallback shows, as in release.

**Recovery.** Saving the fix closes the overlay and retries the boundaries that caught errors,
without a reload.

**Not done.**
- Console errors and warnings, and Solid's and Solid Native's diagnostics, aren't shown over the
  app: read them in the console and RN DevTools (docs/diagnostics.md, "Reading one").
- Release builds have no overlay or dev boundaries. The template's `CrashScreen` catches render
  errors ("New app"); uncaught errors go to RN's native handler, which closes the app.

## Owners

Solid ties what a component creates (memos, effects, cleanups, context lookups) to an owner, the
component, and disposes it with the component. JavaScript can't carry the owner across an
`await`, so code after one runs with none. With Solid 2.0.4:

| After an `await`, or in a handler or timer | What happens |
|---|---|
| `useContext` | Throws "Context can only be accessed under a reactive root" |
| `onCleanup` | Never runs; dev warns (`NO_OWNER_CLEANUP`) |
| `createMemo`, `createEffect` | Work, and are never disposed; no warning |
| `createUIValue`, `createUIMemo`, `toUI` | Kept on the UI thread until the app exits; dev warns once |
| `safeAreaInsets()`, `keyboardHeight()`, `keyboardProgress()` | Work |

**The pattern:** create things while the component is created, read what you need before the
`await`, and let Solid 2's async memos do the awaiting. For code that must create things after an
`await`, take `getOwner()` before it and use `runWithOwner(owner, ...)`.

**UI values need an owner** because they live on the UI thread in a registry by id, and are
disposed with it. Created with no owner, one stays until the app exits: right for a global at a
module's top level, a leak anywhere else.

**Module scope.** With Metro's inline requires (on by default), a module runs the first time one
of its exports is used, often inside a component's body. Its top-level code would then run under
that component's owner, and a module-level `createMemo` or UI value would be disposed with that
component and silently stop updating. So every module's top-level code runs with no owner:
`@vipierozan99/solid-native-metro-config` wraps Metro's module factories (`module-owner.js`) and
the renderer runs each under `runWithOwner(null, …)`. `evaluatingModule()` (renderer) says
whether a module's top-level code is running. Turning inline requires off would slow startup;
a Babel plugin wrapping top-level calls would miss helpers that create things inside.

## Coming from React or Solid 1

What trips people up first (Solid 2's own docs have the rest):

- **Components run once.** No re-render: state is signals (`createSignal`, `createMemo`,
  `createStore`), read where it's used, in JSX or a memo. React hooks and React libraries'
  components don't exist here.
- **Writes are batched until the next flush.** `setCount(2); count()` still gives the old value
  in the same handler (`flush()` forces it). Compute from the updater,
  `setTodos((prev) => [...prev, todo])`, and check conditions inside it, or two quick taps can
  both pass a check made before the first write.
- **No writes in an owned scope.** Writing a signal in a component's body or a memo throws
  `REACTIVE_WRITE_IN_OWNED_SCOPE`: write from handlers, effect callbacks, or outside a root.
- **Don't destructure props or read them in the body.** That reads once; read `props.x` in JSX,
  a memo or a handler. The linter catches it ("New app").
- **`<For>` and `List` take rows differently.** `For` gives the item as a value; `List` as an
  accessor, `item()`, because its rows are recycled (docs/list.md).
- **TextInput has no `value`.** Native owns the text: follow it with `onChangeText`, write it with
  the handle's `setText` or `clear` (docs/textinput.md).

## New app

`templates/app` is a starter app (a counter and a box sprung on the UI thread) with an Android
project. `@vipierozan99/create-solid-native` copies it:

```sh
pnpm create @vipierozan99/solid-native ~/code/my-app --name MyApp --package com.example.myapp
cd ~/code/my-app && pnpm install && pnpm start   # and, in another terminal: pnpm android
```

`--name` defaults to the folder's name in PascalCase, `--package` to `com.<name>`. From a checkout
of this repo, `node packages/create-solid-native/index.mjs` takes the same arguments.

**Where the packages come from.**
- **`pnpm create`** (from npm): the packages of the CLI's own version, all published together.
- **A checkout, inside this repo** (`apps/<dir>`): the workspace packages; run `pnpm install` at
  the root.
- **A checkout, anywhere else:** the CLI packs the checkout's packages into the app's `vendor/`
  and depends on the tarballs, so the app runs the checkout's code. `link:`s don't work: Metro
  doesn't follow them out of the app, and they bring a second solid-js. To take newer packages,
  run the CLI again in a scratch folder, copy its `vendor/`, and reinstall without the lockfile
  (pnpm keeps a `file:` tarball it has seen under the same version).

The app needs pnpm's hoisted layout, which the Gradle paths assume (`nodeLinker: hoisted` in
`pnpm-workspace.yaml` for pnpm 11, `node-linker=hoisted` in `.npmrc` for older ones); the CLI
writes both.

**Config.**
- `@vipierozan99/solid-native-metro-config`: `withSolidNative(config, { root?, devtools? })` runs
  the renderer's setup instead of RN's InitializeCore, stubs LogBox, and gives libraries a
  React-free `react-native` ("Libraries"). `root` is for a monorepo; `devtools: false` leaves RN
  DevTools without the Elements tab (docs/devtools.md).
- `@vipierozan99/solid-native-babel-preset`: RN's preset without React's JSX, Solid's JSX compiler
  for the app and the Solid Native packages, the worklet plugins (core's, then
  `react-native-worklets/plugin`), and the static-styles plugin (docs/styling.md). In dev builds
  it also names components and reactive primitives after the source, as Solid's Vite plugin does
  (`createSignal(0)` assigned to `count` gets `{ name: "count", loc }`), for diagnostics and
  tests' state access (docs/testing.md, "App state"). Release output is unchanged.

**Lint.** `npm run lint` runs ESLint with `eslint-plugin-solid`'s Solid 2 config. It catches the
mistakes that fail silently: destructured props, early returns in components, signals or props
read once outside a tracked scope. Its web-only rules are off; `toUI` counts as a tracked scope.

**Tests.** `npm test` runs Vitest with `@vipierozan99/solid-native-testing`, starting from
`test/App.test.tsx` (docs/testing.md, "Testing an app").

**Render errors in release.** `App.tsx` wraps the app in `CrashScreen`: in release, an `Errored`
whose fallback logs the error and offers "Try again". In dev it renders the app bare so the
overlay keeps the message and code frame. The renderer adds no default boundary: it would hide
crashes from crash reporters.

The template has no iOS project. On Expo: "Expo" below.

## Libraries

RN libraries import `react-native` for its imperative APIs (`Platform`, `NativeModules`,
`TurboModuleRegistry`, `NativeEventEmitter`, …). Its index can load all of RN, React included,
whose JSX our Babel setup doesn't compile (Hermes then rejects the bundle). So
`@vipierozan99/solid-native-metro-config` resolves `react-native`, imported from anywhere but RN
itself, to a React-free index with the APIs that don't need React. A React API (`View`,
`findNodeHandle`, `requireNativeComponent`) is `undefined` there. A library's load of RN's
environment setup resolves to the renderer's, which has already run.

`pnpm check:bundle` keeps the bundle React-free.

### Native views from libraries

A library's native view is a Fabric component: autolinking links its native code, and JS creates
it by name. Its React wrapper can't be used, but the view can, with `nativeComponent` from
`@vipierozan99/solid-native-core`:

```tsx
const Blur = nativeComponent<{ blurAmount?: number; overlayColor?: string; onBlurEnd?: () => void }>(
  "BlurView", // the name its spec gives codegenNativeComponent
  { colors: ["overlayColor"] },
);
<Blur blurAmount={10} overlayColor="#0003" style={{ flex: 1 }} onBlurEnd={() => {}} />
```

Read the library's spec (`*NativeComponent.ts`) for the name and props. List props typed
`ColorValue` in `colors` (style colors convert anyway), and events typed `BubblingEventHandler` in
`bubblingEvents` (others are direct: native's `topFoo` calls `onFoo`). A `ref` gets the host node:
`node.dispatchCommand(name, args)` for the spec's commands, `node.measure` for layout. Whatever
else the wrapper did in JS (defaults, composing views, state) is yours to redo, as
`@vipierozan99/solid-native-navigation` does for react-native-screens. An Expo module's view uses
`requireNativeView` ("Expo" below).

## Expo

An app can use Expo's tooling, and Expo modules whose JS API is imperative (no components, no
hooks), on Expo SDK 58, which pins RN 0.88.1.

**New app.** `pnpm create @vipierozan99/solid-native <dir> --expo` (from a checkout, run the CLI
outside this repo, or Expo gets installed into the workspace), then in the app `pnpm install`,
`pnpm prebuild` (`expo prebuild -p android`) and `pnpm android`. Compared with the plain template:
- `expo` and `@vipierozan99/solid-native-expo` are dependencies; no RN CLI.
- RN 0.88.1, the version SDK 58 pins, where the plain template has 0.89.
- `app.json` has an `expo` object with `"plugins": ["@vipierozan99/solid-native-expo"]`.
- `metro.config.js` wraps `expo/metro-config`'s `getDefaultConfig` with `withSolidNative`: Expo's
  dev host needs Expo's config.
- `index.js` imports `@vipierozan99/solid-native-expo/runtime` after the renderer's setup and
  registers the app as `"main"`, the name Expo's `MainActivity` runs.
- `android/` is generated by prebuild and git-ignored. Scripts set `EXPO_NO_TYPESCRIPT_SETUP=1` so
  `expo start` doesn't ask for `@types/react`.

An existing app can make the same changes by hand.

**`@vipierozan99/solid-native-expo`.**
- Its config plugin edits the generated `MainApplication.kt` as `templates/app` has it by hand:
  the two feature-flag overrides core's UI-thread layer needs, and core's package first among the
  app's packages, so `<TextInput>` is core's (docs/textinput.md, "Installing it"). It's
  idempotent.
- `runtime` loads Expo's web globals (`URL`, `TextDecoderStream`, `structuredClone`,
  `expo/fetch`, …) without the `expo` entry, which sets up React's `AppRegistry`.
- `views` has `requireNativeView(moduleName, viewName?)`: a Solid component over an Expo module's
  native view, taking events from Expo's view config and giving `ref` the view's async functions.

```tsx
import { requireNativeView } from "@vipierozan99/solid-native-expo/views";
const Image = requireNativeView<{ source: unknown; contentFit?: string; onLoad?: (e) => void }, { startAnimating(): Promise<void> }>("ExpoImage");
<Image source={[{ uri, width: 300, height: 200 }]} contentFit="cover" onLoad={…} ref={(image) => image.startAnimating()} />
```

The module's React wrapper may convert props first (sources, defaults); with the raw view, that's
yours to do. Checked with `expo-linear-gradient` and `expo-image`.

**What works:** `expo prebuild` with Expo's template, config plugins and autolinking; `expo
start` with HMR, fast refresh and the overlay; release bundling; `expo-constants`,
`expo-file-system` and `expo-keep-awake` in debug and release (R8 on). React's core package is
bundled because `expo-modules-core` imports it, but nothing calls it.

**What doesn't:**
- Modules whose JS API is a component or hook (`expo-image`'s `Image`, `expo-camera`,
  `expo-video`, `useFonts`): their views work through `requireNativeView` and their functions
  through the module, but their React conveniences are yours to redo.
- `expo-router` (React), `registerRootComponent`, and Expo Go (it lacks our native modules; use a
  development build, `expo run:android`).
- iOS: `--expo` apps prebuild Android only. On iOS the same feature flags would go in the
  generated `AppDelegate` through a config plugin mod.

**CI** (`.github/workflows/expo.yml`) makes an app with `--expo` outside the checkout, as a user
would, runs prebuild, checks the plugin's edits and makes a release bundle that fails on any
Metro warning. A full Gradle build runs weekly and when the Expo, RN or React version moves.
