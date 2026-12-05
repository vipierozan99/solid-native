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
