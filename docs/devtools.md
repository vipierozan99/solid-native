# Devtools and debugging

How to debug a Solid Native app: RN DevTools (a Chrome DevTools window with Elements, Console,
Sources and Network tabs), the dev overlay, and the dev menu. Then how it works, what doesn't,
and what's planned. Checked on the Android emulator (debug build, RN 0.88.1, Solid 2.0.4) with
the playground (`apps/example`) and an app made by `create-solid-native`.

## Setup

Nothing to add: an app whose `metro.config.js` uses `withSolidNative` (`create-solid-native`'s
apps and the playground do) gets it all in dev builds. You need Chrome or Edge installed:
RN DevTools opens in it.

```sh
cd apps/example
pnpm start            # the dev server (Metro); keep it running
pnpm android          # in a second terminal: build, install and open the app
```

Then open DevTools, either way:
- press `j` in the dev server's terminal, or
- open the dev menu on the device (Ctrl+M on the emulator, or `adb shell input keyevent 82`) and
  pick "Open DevTools".

One window per app; reopening it reconnects. It stays connected across reloads.

The playground has a screen for each tab: **Console** (logs of every kind, a `debugger` pause,
a thrown error, a Solid dev warning) and **Fetch** (real requests to dummyjson.com, a public
test API, with Solid 2's async: search as you type with `isPending` and `latest`, errors with
`Errored` and `refresh`, an optimistic like with `action` and `createOptimistic` that reverts
when the server fails). Both are under "Data and debugging" in its menu, or open one directly:
`adb shell am start -n com.solidexample/.MainActivity --es screen fetch`.

After changing `metro.config.js` or updating `@solid-native/metro-config`, restart the dev
server: it loads the DevTools changes when it starts.

## The tabs

| Tab | What it does in a Solid Native app |
| --- | --- |
| **Elements** | The native view tree, live; styles (editable), box model, picking a view by touch. Ours: see below. |
| **Console** | The app's `console.*` logs and Solid's dev warnings; evaluates JS in the app. `$0` is the selected view. |
| **Sources** | The app's and the packages' sources (through source maps); breakpoints, `debugger`, stepping. |
| **Network** | `fetch` and `XMLHttpRequest`: headers, status, timing, response bodies. RN reports these from native. |
| **Performance**, **Memory** | RN's own (JS profiling, heap snapshots); not checked with Solid Native yet. |

The Components and Profiler tabs (React DevTools) are hidden: they show React's component tree,
and a Solid app has none. See [the plan](#plan) for a Solid one.

### Elements

- **The tree**: each surface's native views by name (`View`, `Text`, `ScrollView`, a library's
  `RNSScreen`, an Expo module's `ExpoImage`) and their text. Each view's props are attributes
  (handlers show as `ƒ`), its style is one `style` attribute, and `component` is the app
  component it was created in (`Inbox`, from Solid's owner names; Solid Native's primitives and
  Solid's control flow are skipped). Views added, removed and changed show up as they happen.
  The gesture root view and gesture host around every surface (docs/gestures.md) are left out:
  a surface shows the app. A `GestureDetector`'s or a `ScrollView`'s `RNGestureHandlerDetector`
  shows, around its child; a `Pressable` or `<Text onPress>` is just its view.
- **Hover** a node to outline its view on the device, as Chrome does a page's: content
  (blue), padding (green), border (yellow) and margin (orange).
- **Pick a view by touch**: the arrow at the top left (or Ctrl+Shift+C), then touch the device.
  The view under your finger is outlined as you move; lifting selects it in the tree. While
  picking, touches don't reach the app.
- **Styles** shows the view's style as an element's inline style, in CSS names
  (`background-color`), and edits it: click a value to change it, click after the last line to
  add a property, untick one to switch it off. The view changes on the device at once, until
  the app writes its style again (a signal changes, a re-render of that view's props).
  - Values: `16` and `16px` are both 16, `50%` and colors are as in RN, JSON works for the rest
    (`transform: [{"rotate": "10deg"}]`, `shadow-offset: {"width": 0, "height": 2}`).
  - Any RN style key works, in CSS spelling: `padding-horizontal`, `elevation`,
    `text-align-vertical`.
  - `(UI value)`: an animated value that lives on the UI thread (`@solid-native/animated`). It
    stays as it is.
  - Shorthands are listed first, so the pane strikes out what RN overrides: in RN
    `border-bottom-width` beats `border-width` wherever each is.
- **Computed** has the style, the view's position on the page (`layout.x`, `layout.y`), and the
  box diagram: size, padding, border and margin, resolved from the style as Yoga does
  (`paddingStart` over `paddingLeft` over `paddingHorizontal` over `padding`; percentages are of
  the parent's width). Double-click a number in the diagram to change it.
- **Edit an attribute** (double-click it): the prop changes on the device, until the app writes
  it again. `style="padding: 4; backgroundColor: red"` sets the whole style.
- **Use a view in the Console**: the selected view is `$0` (see below), or right-click a node,
  "Store as global variable".

### Console

- The app's logs, with the file and line they come from (source-mapped).
- Solid's dev build reports reactivity mistakes here, with the component path and a docs link:

  ```
  [STRICT_READ_UNTRACKED] Reactive value read directly in <App> will not update. Move it into a
  tracking scope (JSX, a memo, or an effect's compute function).
    in children › computed › children › <App>
  ```

- What you type runs in the app (Hermes). `$0` is the view selected in Elements and `$1` to `$4`
  the ones selected before it: their host nodes, with `nativeProps`, `style`, `children`,
  `parent`, `measure(callback)` and `dispatchCommand(name, args)`. Chrome's other helpers (`$`,
  `$$`, `inspect()`, `copy()`) aren't there: Hermes has none.

Logs also go to logcat (`adb logcat -s ReactNativeJS`), not to the dev server's terminal (RN
stopped that in 0.77, for React apps too).

### Sources

The bundle comes with its source map, so Sources lists the app's `.tsx` files and the packages'
sources (Ctrl+P to open one). Breakpoints, `debugger;`, stepping, scope and watch work, as in
an RN app. Exceptions can pause there too ("Pause on exceptions").

### Network

Every `fetch` and `XMLHttpRequest`: method, URL, status, headers, timing and the response body.
In an Expo
app (`expo start`), Expo's own "Expo Network" tab is there too.

## Beside DevTools

- **The dev overlay** (docs/dx.md): compile errors, render errors and uncaught errors on the
  device, with stacks mapped to source and a code frame. Saving the fix closes it.
- **Fast refresh**: saving a file re-runs it in the app (docs/dx.md).
- **The dev menu** (Ctrl+M on the emulator): Reload, Open DevTools, Change Bundle Location,
  Disable Fast Refresh, and:
  - **Toggle Element Inspector**: an inspector on the device. Touch a view to outline it
    (margin, border, padding, content) and see, in a panel, the app components it was made in
    (`Playground › Inbox › Row`), its size and box, and its style. The panel moves out of the
    view's way. Lifting the finger also selects the view in DevTools' Elements tab, if DevTools
    is open, and makes it `$0` in the Console. ✕ or the menu item again closes it.
  - **Show Perf Monitor**: UI-thread FPS, dropped frames and stutters, in a corner. It's a
    system overlay, so the first time Android opens "Display over other apps" for the app: allow
    it, go back, and it shows. Or grant it beforehand:
    `adb shell appops set com.solidexample SYSTEM_ALERT_WINDOW allow` (your app's package).

## When it doesn't work

- **No Elements tab, or React's Components tab shows**: the dev server was started before
  `withSolidNative` took effect (or before an update). Restart it, then reopen DevTools.
- **The tree is empty**: a release build. DevTools' app side is in dev builds only.
- **DevTools doesn't open with `j`**: no Chrome or Edge found. Open
  `http://localhost:8081/json/list` and, in Chrome or Edge, `http://localhost:8081` followed by
  the app's `devtoolsFrontendUrl`.
- **A style edit is gone**: the app wrote that view's style again. Edits are for trying things;
  copy what works into the code.
- **Show Perf Monitor opens Android's settings**: that's the overlay permission (see above);
  allow it and go back.
- **Turning it off**: `withSolidNative(config, { devtools: false })` gives DevTools as RN ships
  it (no Elements tab, React DevTools' tabs back).

## How it works

Chrome DevTools talks CDP to the app through the dev server's inspector proxy
(@react-native/dev-middleware). Hermes speaks CDP's JS domains (Runtime, Debugger, Console),
and RN's native side the Network domain. For the rest:

- **The page.** RN's frontend has the Elements panel's code but doesn't register it, and it
  registers React DevTools' tabs. The dev server serves RN's page with the Elements panel added
  (`panels/elements/elements-meta.js`), and a script, `devtools-page.js` in
  `@solid-native/metro-config`, that takes React DevTools' tabs out once the window is up.
- **The DOM.** Hermes has no DOM and rejects DOM, CSS and Overlay requests. A custom message
  handler on the proxy (`devtools.cjs`) answers them: it calls the renderer's
  `__SOLID_NATIVE_DEVTOOLS__` (`packages/renderer/src/devtools.ts`, installed in dev builds)
  with `Runtime.evaluate`. The app reports changes to the tree through a binding the handler adds
  (`Runtime.addBinding`), which it turns into DOM events. A view's id is its tag.
- **Styles** are each view's inline style, given a style sheet id and source ranges so the pane
  edits it: its edits come back as `CSS.setStyleTexts`, which sets the view's style.
- **Getting in.** Neither `react-native start` nor `expo start` lets an app's config pass the
  proxy a handler, but both create the dev middleware after loading `metro.config.js`:
  `withSolidNative` wraps `createDevMiddleware` there, in RN's CLI's copy and Expo's CLI's, and
  keeps the handler Expo's passes (its network tab).

## What doesn't

- **`solid-devtools`** (the browser extension and `@solid-devtools/*`): Solid 1.9 only, and built
  for the DOM.
- **Console logs on the device**: `console.warn`/`console.error` show in the Console and logcat
  only. Solid's diagnostics and Solid Native's also show in the dev overlay (docs/diagnostics.md).
- **The box diagram**: `auto` margins count as 0, and layout is taken as left-to-right.
- **The Perf Monitor's JS FPS**: as in React apps on the new architecture, it shows the UI
  thread only. RN's newer Perf Monitor (`perfMonitorV2Enabled`, off by default) records traces
  for DevTools' Performance tab instead; not tried.

## What Solid 2 gives tools

Solid 2 builds devtools hooks in, instead of leaving them to an extension:
- `OBSERVE` (every build): `diagnostics.subscribe(listener)` for the dev warnings as records
  (code, severity, message, owner path), `ownerPath(subject)` for the component path of an
  owner or signal (the Elements tab's `component`), `exclude(owner)` so a tool's own UI isn't
  reported.
- `DEV` (dev build): `getChildren`, `getSignals`, `getParent`, `getSources` and `getObservers`
  walk the owner and dependency graph, `setSignal` writes a signal, and `hooks` notify on
  changes.
- `@solidjs/signals/attribution`: the "why did this run" engine. `why(scope)` is a memo's or
  effect's re-run history, `subscriptions(scope)` its current dependencies; it records
  interactions (a tap, its writes, the scopes that re-ran, the commit), waterfalls, held writes
  and per-write costs (`costs`, `feedback`). The production build gets an inert copy.

React's tools can say a component rendered, and that its hooks changed. With these, ours can
say which signal a native prop reads, which write changed it, which tap made that write, and
what each step cost. That's where the plan below puts us ahead.

## Plan

Where we're ahead of React DevTools, or can be, because each native prop is bound to the
signals it reads:

1. **Where a value comes from, in the Elements tab.** Select a view, pick an attribute or a
   style property, and see what drives it: `style.opacity` ← `isPending(results)` in `<Search>`
   ← `query` ← last written by `onChangeText`, with each step's source location and a jump to
   it in Sources. Built on `subscriptions` and `why`, and on the renderer recording which
   effect sets each prop. React has no equivalent: a prop comes from a whole re-render.
2. **A component tree, with signals.** Solid's owner tree: components, their props, their
   signals and memos with live values, editable with `DEV.setSignal`. An edit changes only the
   native props that read it, at once. Selecting a component outlines its views. Two ways to
   show it:
   - **(b) In the Components tab**, by answering React DevTools' protocol from the app (the
     tab's backend talks over the `__FUSEBOX_REACT_DEVTOOLS_DISPATCHER__` binding): signals and
     memos where React shows hooks. Reuses a UI people know; the protocol is React DevTools'
     internal one and changes with its versions, so each RN upgrade needs checking. The
     Profiler stays hidden: Solid has no re-renders to time.
   - **(c) A Solid tab of our own**, registered in the page as the Elements panel is, over the
     same handler and global. Ours to shape (the dependency graph, items 1 and 3 in one place),
     but its UI is ours to build.
3. **An interaction timeline, in place of a render profiler.** For each tap or keystroke: the
   writes it made, the scopes that re-ran and why, the requests and async holds it waited on,
   and the native commit, with costs, from the attribution engine's interaction records. React's
   Profiler times renders; this explains cause and effect.
4. **Solid's warnings in the tree**: the node a warning concerns, marked in the Elements tab.
   (On the device, done: the dev overlay counts them, docs/diagnostics.md.)
5. **Signals kept across an edit.** Fast refresh already swaps a component in place and keeps
   its parent's state. Owner names are stable, so an edited component's signals could keep their
   values too, where React Refresh keeps state only when the hooks match.

To measure, not assume: bundle size without React and its reconciler (the release bundle is
2.1 MB today, with no React baseline taken), and time to first frame against a React app.
