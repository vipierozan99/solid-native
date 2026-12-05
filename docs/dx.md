# Developer experience (M6)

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
is a React surface, so it was stubbed out until now: compile errors and uncaught errors were
dropped silently, and a component that threw halted Solid with the screen frozen as it was.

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

**Checked on the emulator:**
- A syntax error in `ListDemo.tsx` showed as "Compile error" with Metro's code frame. Saving
  the fix closed the overlay.
- A throw in `ListDemo`'s body showed as "Render error" with its stack, and Solid didn't halt.
  Saving the fix rendered the screen again.

`packages/core/test/dev-overlay.test.tsx` covers render errors and their recovery, compile
errors, and Dismiss.

**Not done.**
- Stacks aren't symbolicated: frames in the main bundle show bundle line numbers. RN's
  `symbolicateStackTrace` (Metro's `/symbolicate` endpoint) could map them.
- Console errors and warnings aren't collected (`addLog` and `addConsoleLog` do nothing).
- Release builds have no overlay and no boundaries: uncaught errors go to RN's native handler,
  as before.

## New app

`templates/app` is a starter app: a counter and a box sprung on the UI thread, with an Android
project (no iOS yet). `create-solid-native` copies it:

```sh
node packages/create-solid-native/index.mjs ~/code/my-app --name MyApp --package com.example.myapp
cd ~/code/my-app && pnpm install && pnpm start   # and, in another terminal: pnpm android
```

`--name` defaults to the folder's name in PascalCase, `--package` to `com.<name>`. It renames
the app, its Android application id and its Kotlin package.

**Where the app goes.**
- **In this repo** (`apps/<dir>`): the app uses the workspace packages, like the example. Run
  `pnpm install` at the root.
- **Anywhere else:** the `@solid-native` packages aren't published, so the CLI packs them from
  the checkout into the app's `vendor/` and depends on the tarballs (`file:./vendor/…tgz`).
  `link:`s don't work: Metro doesn't follow them out of the app, and they bring the repo's
  solid-js as a second copy. The app gets its own node_modules in pnpm's hoisted layout, which
  the Gradle paths assume (`nodeLinker: hoisted` in `pnpm-workspace.yaml` for pnpm 11,
  `node-linker=hoisted` in `.npmrc` for older ones). To take newer packages, run the CLI again
  in a scratch folder and copy its `vendor/`.

**The config it uses.** Two packages hold what the example's configs used to:
- `@solid-native/metro-config`: `withSolidNative(config, { root? })` runs the renderer's setup
  before the entry instead of RN's InitializeCore, resolves LogBox to the renderer's stub, and
  gives react-native-worklets a React-free `react-native`. `root` is for a monorepo.
- `@solid-native/babel-preset`: RN's preset without its React JSX transforms, Solid's JSX
  compiler (universal, targeting `@solid-native/renderer`) for the app's files and the
  `@solid-native` packages' (they ship TypeScript source), and the worklet plugins when
  `@solid-native/animated` is installed.

**Checked on the emulator** (debug, x86_64): an app created in a folder outside the repo
installed, built and ran. A tap sprang the box, an edit to `App.tsx` applied without a reload, a
throw in `App` showed the overlay, and saving the fix rendered the app again.

**Not done.** iOS; publishing the packages to npm, which would replace `vendor/`; Expo
prebuild.
