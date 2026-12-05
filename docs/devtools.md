# Devtools and debugging

What a Solid Native app can use to debug today, what doesn't work, and what to build. Checked
on the emulator (Android, debug build, RN 0.88.1, Solid 2.0.4) with an app made by
`create-solid-native`.

## The Elements tab

RN DevTools (the dev menu's "Open DevTools", or `j` in the dev server's terminal) has an
Elements tab for a Solid Native app, as for a web page:
- **The tree**: each surface's native views by name (`View`, `Text`, `ScrollView`, a library's
  `RNSScreen`, an Expo module's `ExpoImage`) and their text, with each view's props as attributes,
  its style as one `style` attribute, and `component`: the app component it was created in
  (Solid's owner names, past Solid Native's primitives and Solid's control flow). It follows
  the app: views added, removed and changed show up as they happen.
- **Hover** a node to outline its view on the device, as Chrome does a page's: content,
  padding, border and margin, each in its color.
- **Styles** shows the view's style as an element's inline style, in CSS names
  (`background-color`), and edits it: change, add or untick a property and the view changes
  on the device, until the app writes its style again. `16` and `16px` are both 16; JSON values
  (`transform: [{"rotate": "10deg"}]`) work too. A value shown as `(UI value)` lives on the UI
  thread and stays as it is. Shorthands come first, so the pane strikes out what RN overrides
  (`border-width` before `border-bottom-width`, which wins in RN wherever it is).
- **Computed** has the style, the view's page position (`layout.x`, `layout.y`), and the box
  diagram: size, padding, border and margin, resolved from the style as Yoga does
  (`paddingStart` over `paddingLeft` over `paddingHorizontal` over `padding`; percentages of the
  parent's width). The diagram's numbers can be edited too.
- **`$0`** in the Console is the view selected in the tree (its host node: `$0.nativeProps`,
  `$0.style`, `$0.measure(...)`), and `$1` to `$4` the ones selected before it. Hermes has no
  console command-line API, so these are globals the selection sets.
- **Select an element** (the arrow, or Ctrl+Shift+C): touch the device to outline the view
  under your finger, lift to select it in the tree.
- **Edit an attribute** (double-click it): the prop changes on the device, until the app writes
  it again. `style="padding: 4; backgroundColor: red"` sets the style.

Checked on the emulator with `react-native start` and with `expo start` (whose own "Expo
Network" tab keeps working beside it).

**How.** Hermes has no DOM, so RN's frontend leaves Elements out and the app rejects its
requests. `withSolidNative` (`@solid-native/metro-config`, `devtools.cjs`) adds both halves to
the dev server: it serves RN's DevTools page with the Elements panel registered, and gives the
inspector proxy a custom message handler that answers the DOM, CSS and Overlay domains by
calling the renderer's `__SOLID_NATIVE_DEVTOOLS__` (`packages/renderer/src/devtools.ts`, dev
builds only) with `Runtime.evaluate`, and turns the app's reports of tree changes (through a
`Runtime.addBinding` binding) into DOM events. Neither CLI lets an app's config pass the proxy
a handler, but both create the dev middleware after loading `metro.config.js`: the config wraps
`createDevMiddleware` there. `withSolidNative(config, { devtools: false })` leaves DevTools as
RN ships it.

Not done: the Components and Profiler tabs, which stay React's (see below); `auto` margins and
right-to-left layout in the box diagram; `$`, `$$`, `inspect()` and the console's other DOM
helpers.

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

**Network.** RN 0.88 reports the app's requests (fetch, XMLHttpRequest) from native, without
React: the Network tab shows each with its headers, status, timing and response body. Checked
with a `fetch` from the example app.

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
  listens for `toggleElementInspector`). The Elements tab's "select an element" does the same.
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

1. **Solid's warnings in the overlay**: subscribe to `OBSERVE.diagnostics` in the dev error
   store, as warnings beside the errors.
2. **Signals in DevTools**: a sidebar pane or a panel of the component tree's signals and their
   values (`DEV.getSignals`, editing with `DEV.setSignal`), over the same handler and global.
