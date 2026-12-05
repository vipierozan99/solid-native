# Devtools and debugging

What a Solid Native app can use to debug today, what doesn't work, and what to build. Checked
on the emulator (Android, debug build, RN 0.88.1, Solid 2.0.4) with an app made by
`create-solid-native`.

## What works

**RN DevTools' JS debugger.** Metro lists the app as a Hermes target (`/json/list`, "React
Native Bridgeless"). The dev menu's "Open DevTools" (or `j` in Metro's terminal) opens RN
DevTools on it. Driving the same protocol (CDP, through Metro's inspector proxy) from a script:
- `Runtime.evaluate` runs code in the app.
- The bundle arrives with its source map URL. The map lists the app's `.tsx` files and the
  packages' sources by their paths on Metro, so the Sources tab shows them and breakpoints map
  to them.
- `console` calls arrive as `Runtime.consoleAPICalled`: the Console tab shows the app's logs.
- `debugger` pauses with call frames.

The proxy accepts several debuggers at once (`supportsMultipleDebuggers`) and only clients
whose `Origin` is the dev server's host (`localhost` and the like).

**Logs.** `console.*` goes to logcat (`ReactNativeJS`) and to RN DevTools' Console. Not to
Metro's terminal: RN stopped streaming logs there in 0.77, so this matches a React app.

**Solid's dev build** (new: `@solid-native/metro-config` adds the `development` condition for
`solid-js` and `@solidjs/*` in dev bundles; Metro sets none, so we had Solid's production build).
It reports reactivity mistakes with the component path and a docs link, for example:

```
[STRICT_READ_UNTRACKED] Reactive value read directly in <App> will not update. Move it into a
tracking scope (JSX, a memo, or an effect's compute function).
  in children › computed › children › <App>
```

It costs about 35 KB in the dev bundle; release bundles keep the production build.

**The dev overlay** (docs/dx.md): compile, render and uncaught errors, with stacks mapped to
source and a code frame.

**Native tools in the dev menu.** Reload, Change Bundle Location, Disable Fast Refresh, and the
Perf Monitor (UI-thread FPS, dropped frames, stutters; it needs Android's "display over other
apps" permission, as in any RN app).

## What doesn't

- **Element Inspector** (dev menu): does nothing. RN implements it in React (its `AppContainer`
  listens for `toggleElementInspector`).
- **React DevTools** (RN DevTools' Components and Profiler panels): React only. Our setup leaves
  out React DevTools' backend.
- **`solid-devtools`** (the browser extension and its `@solid-devtools/*` packages): Solid 1.9
  only, and built for the DOM.
- **Console errors and warnings in the overlay**: LogBox's `addLog` and `addConsoleLog` do
  nothing in our stub. Solid's warnings are in logcat and RN DevTools only.

## What Solid 2 gives tools

Solid 2 builds devtools hooks in, instead of leaving them to an extension:
- `OBSERVE` (every build): `diagnostics.subscribe(listener)` for the diagnostics above as
  records (code, severity, message, owner path), `ownerPath(subject)` for the component path of
  an owner or signal, `exclude(owner)` so a tool's own UI isn't reported.
- `DEV` (dev build): `getChildren`, `getSignals`, `getParent`, `getSources` and `getObservers`
  walk the owner and dependency graph, `setSignal` writes a signal, and `hooks` notify on
  changes.

## What to build

In order of value for the work:

1. **Solid's diagnostics in the overlay.** Subscribe to `OBSERVE.diagnostics` in the dev error
   store, as warnings beside the errors (a count badge rather than a full-screen overlay). Small.
2. **An element inspector.** Listen for the dev menu's `toggleElementInspector` event; while on,
   a tap finds the native view under it (the renderer knows each view's node), highlights it,
   and shows its component path (`OBSERVE.ownerPath` of the owner that created it), its props
   and its layout. Medium: the renderer has to record which owner created each node, in dev.
3. **A component and signal inspector.** A page Metro serves (middleware in
   `@solid-native/metro-config`) that connects to the app as one more CDP client and calls into
   a global the renderer installs in dev (`__SOLID_NATIVE_DEVTOOLS__`), built on `DEV`: the
   owner tree, each owner's signals and their values, editing a value with `setSignal`, and
   highlighting a component's views on the device. `Runtime.evaluate` is the whole transport,
   so the app needs no socket of its own. Larger.

RN DevTools can't host a custom panel today, so 3 would be a page of its own beside it.
