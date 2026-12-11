# Devtools and debugging

How to debug a Solid Native app: RN DevTools (a Chrome DevTools window with Elements, Console,
Sources and Network tabs), the dev overlay, and the dev menu; how it works, and what doesn't.
Checked on the Android emulator (debug build, RN 0.88.1, Solid 2.0.4) with the playground
(`apps/example`) and an app made by `create-solid-native`.

## Setup

Nothing to add: an app whose `metro.config.js` uses `withSolidNative` (as `create-solid-native`'s
apps and the playground do) gets it all in dev builds. RN DevTools opens in Chrome or Edge, so one
must be installed.

```sh
cd apps/example
pnpm start            # the dev server (Metro); keep it running
pnpm android          # in a second terminal: build, install and open the app
```

Open DevTools with `j` in the dev server's terminal, or from the dev menu (Ctrl+M on the
emulator, or `adb shell input keyevent 82`): "Open DevTools". It stays connected across reloads.

After changing `metro.config.js` or updating `@vipierozan99/solid-native-metro-config`, restart the
dev server: it loads the DevTools changes when it starts.

The playground's **Console** and **Fetch** screens (under "Data and debugging") exercise each
tab: every kind of log, a `debugger` pause, a Solid dev warning, and real requests with Solid 2's
async (`isPending`, `Errored`, `createOptimistic`). Open one directly with
`adb shell am start -n com.solidexample/.MainActivity --es screen fetch`.

## The tabs

| Tab | What it does in a Solid Native app |
| --- | --- |
| **Elements** | The native view tree, live; editable styles and props, box model, picking a view by touch. |
| **Console** | `console.*` logs (source-mapped) and Solid's dev warnings; evaluates JS in the app (Hermes). |
| **Sources** | The app's and the packages' sources through source maps; breakpoints, `debugger;`, stepping, pause on exceptions. |
| **Network** | `fetch` and `XMLHttpRequest`: headers, status, timing, bodies. In an Expo app, Expo's "Expo Network" tab is there too. |
| **Performance**, **Memory** | RN's own; not checked with Solid Native. |

React DevTools' Components and Profiler tabs are hidden: a Solid app has no React tree, and there
is no Solid component tree yet.

### Elements

The tree is each surface's native views by name (`View`, `Text`, a library's `RNSScreen`, an Expo
module's `ExpoImage`), with their props as attributes (handlers as `ƒ`), the style as one `style`
attribute, and `component`: the app component the view was created in (from Solid's owner names,
skipping Solid Native's primitives and control flow). Changes show as they happen. The gesture
root and gesture host around every surface are left out; a `Pressable` is just its view.

- **Hover** a node to outline its view on the device (content, padding, border, margin).
- **Pick a view by touch**: the arrow at the top left (Ctrl+Shift+C), then touch the device;
  lifting selects it. While picking, touches don't reach the app.
- **Styles** shows the style in CSS names (`background-color`) and edits it on the device: change
  a value, add a property, untick one. `16` and `16px` are both 16; JSON works for the rest
  (`transform: [{"rotate": "10deg"}]`); any RN key works in CSS spelling (`padding-horizontal`).
  `(UI value)` marks an animated value that lives on the UI thread; it can't be edited.
  Shorthands come first, so the pane strikes out what RN overrides (`border-bottom-width` beats
  `border-width`).
- **Computed** has the view's position and the box diagram, resolved as Yoga does
  (`paddingStart` over `paddingLeft` over `paddingHorizontal` over `padding`).
- **Attributes**: double-click one to change the prop. `style="padding: 4; backgroundColor: red"`
  sets the whole style.

**An edit lasts until the app writes that prop or style again** (a signal changes). Edits are for
trying things; copy what works into the code.

### Console

Solid's dev build reports reactivity mistakes here, with the component path:

```
[STRICT_READ_UNTRACKED] Reactive value read directly in <App> will not update. Move it into a
tracking scope (JSX, a memo, or an effect's compute function).
  in children › computed › children › <App>
```

`$0` is the view selected in Elements, `$1` to `$4` the ones before it: host nodes with
`nativeProps`, `style`, `children`, `parent`, `measure(callback)` and
`dispatchCommand(name, args)`. Chrome's other helpers (`$`, `$$`, `inspect()`, `copy()`) don't
exist in Hermes.

Logs also go to logcat (`adb logcat -s ReactNativeJS`), not to the dev server's terminal.

## Beside DevTools

- **The dev overlay** (docs/dx.md): compile, render and uncaught errors on the device, with
  source-mapped stacks. Saving the fix closes it.
- **Fast refresh** (docs/dx.md).
- **The dev menu** (Ctrl+M on the emulator):
  - **Toggle Element Inspector**: touch a view to outline it and see the components it was made
    in (`Playground › Inbox › Row`), its box and its style. It also selects the view in Elements
    and makes it `$0`.
  - **Show Perf Monitor**: UI-thread FPS and dropped frames. It's a system overlay: the first
    time, Android opens "Display over other apps"; allow it and go back. Or grant it beforehand:
    `adb shell appops set com.solidexample SYSTEM_ALERT_WINDOW allow` (your app's package).
- **The app's state at a terminal** (in this repo): `pnpm e2e:state <testID>` prints the signals,
  memos and stores of the component that rendered that view, by name, with their values;
  `get <name>` and `set <name> <json>` read and write one. `pnpm e2e:eval '<expression>'` evaluates
  anything in the app's runtime. Both attach to the running app without restarting it
  (testing.md, "App state").

## When it doesn't work

- **No Elements tab, or React's Components tab shows**: the dev server started before
  `withSolidNative` took effect. Restart it and reopen DevTools.
- **The tree is empty**: a release build. DevTools' app side is in dev builds only.
- **`j` doesn't open DevTools**: no Chrome or Edge found. Open `http://localhost:8081/json/list`
  and, in Chrome or Edge, `http://localhost:8081` followed by the app's `devtoolsFrontendUrl`.
- **A style edit is gone**: the app wrote that style again.
- **Turning it off**: `withSolidNative(config, { devtools: false })` gives DevTools as RN ships
  it.

## How it works

DevTools talks CDP to the app through the dev server's inspector proxy
(@react-native/dev-middleware). Hermes answers the JS domains (Runtime, Debugger, Console) and
RN's native side the Network domain. Solid Native adds the rest:

- **The page.** The dev server serves RN's frontend with the Elements panel registered, plus a
  script (`devtools-page.js` in `@vipierozan99/solid-native-metro-config`) that removes React
  DevTools' tabs.
- **The DOM.** Hermes has no DOM, so a message handler on the proxy (`devtools.cjs`) answers DOM,
  CSS and Overlay requests by calling the renderer's `__SOLID_NATIVE_DEVTOOLS__`
  (`packages/renderer/src/devtools.ts`, dev builds only) through `Runtime.evaluate`. The app
  reports tree changes through a `Runtime.addBinding` binding, which the handler turns into DOM
  events. A view's id is its tag; its style is an inline style sheet, so style edits come back as
  `CSS.setStyleTexts`.
- **Getting in.** Neither `react-native start` nor `expo start` lets the app's config pass the
  proxy a handler, but both create the dev middleware after loading `metro.config.js`, so
  `withSolidNative` wraps `createDevMiddleware` there (keeping Expo's own handler).

## What doesn't

- **A Solid component tree** (owners, props, signals): not built.
- **`solid-devtools`**: Solid 1.9 only, and built for the DOM.
- **Warnings on the device**: warnings and diagnostics show in the Console and logcat only, by
  design (docs/diagnostics.md).
- **The box diagram**: `auto` margins count as 0, and layout is taken as left-to-right.
- **The Perf Monitor's JS FPS**: it shows the UI thread only, as in React apps on the new
  architecture.
