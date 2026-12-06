# Styling

How styles get from a component to Fabric, and how they compare with React Native's
`StyleSheet`. Status: **plan**. Each step below is marked as it lands.

## Where it starts

- `style` takes an object, an array or a falsy value. The renderer flattens it, diffs it key
  by key against the last style (`setStyle` in `packages/renderer/src/host.ts`), and sends
  Fabric only the keys that changed. A value read from a signal updates only that view.
- Colors are converted to ARGB ints (`processColor` in `packages/renderer/src/props.ts`).
  Nothing else is converted.
- `Style` is untyped (`Record<string, unknown>`).
- There's no `StyleSheet`, `PlatformColor`, `useWindowDimensions` or `useColorScheme`. The
  imperative APIs (`Dimensions`, `Appearance`, `Alert`, `Linking`, …) can be imported from
  `react-native` through the React-free shim (docs/dx.md, "Libraries"), but none has been
  run.

## What RN does that we don't

RN's view config converts these style keys in JS before they reach native
(`ReactNativeStyleAttributes.js`), unless `enableNativeCSSParsing` is on (it's off by default
in 0.88):

| Key | Converter | Example that needs it |
|---|---|---|
| `boxShadow` | `processBoxShadow` | `"0 2px 4px #0003"` |
| `filter` | `processFilter` | `"blur(4px)"` |
| `backgroundImage` | `processBackgroundImage` | `"linear-gradient(#fff, #000)"` |
| `backgroundSize`, `backgroundPosition`, `backgroundRepeat` | `process…` | |
| `transform` | `processTransform` | `"rotate(45deg) scale(2)"` |
| `transformOrigin` | `processTransformOrigin` | `"top left"` |
| `aspectRatio` | `processAspectRatio` | `"16/9"` |
| `fontVariant` | `processFontVariant` | `"small-caps"` |
| `fontVariationSettings` | `processFontVariationSettings` | always converted |

Colors inside these (`boxShadow`'s color, a gradient's stops) are converted by the same
functions.

## Why not imitate the styling libraries

The popular RN styling libraries mostly work around React:
- Unistyles 3 keeps styles in C++ to update the shadow tree without re-rendering.
- Tamagui compiles styled components away.
- RN's advice to define styles outside the component avoids a new object on every render.

Solid gets these for free. A component runs once, a style that reads a signal updates only the
views that read it, and components leave nothing behind at runtime. What's left is
compatibility (the same keys and APIs as RN) and making the reactive environment available as
signals.

### Hoisted styles cost an effect today

The JSX compiler can't tell whether `styles.box` is reactive, so `style={styles.box}`
compiles to a getter, and `applyProps` makes an effect for it. That effect never runs again.
`style={{ padding: 8 }}` compiles to a plain value and costs no effect. So hoisting a style,
as RN recommends, costs one effect per element; for a 1,000-row list, that's 1,000 effects.

## Plan

1. **Check the conversion gap on the emulator.** *Done.* The example's "Styles" screen
   (`--es screen styles`) renders each example above. Before the fix, the first one,
   `boxShadow: "4px 4px 6px rgba(0,0,0,0.5)"`, crashed the view manager: native showed
   `Error while updating property 'boxShadow' … String cannot be cast to ReadableArray`. The
   string forms don't just fail to draw; they throw.
2. **Convert the keys RN converts.** *Done.* `toNativeStyleValue` (`renderer/src/props.ts`)
   runs RN's converters (`renderer/src/style.ts`) for style keys; component props still go
   through `toNativeValue`. On the emulator, every case draws: string and object
   `boxShadow`, `blur(3px)` and grayscale filters, linear and radial gradients, the string
   transform, `transformOrigin: "top left"`, `aspectRatio: "3/1"`. `fontVariant:
   "small-caps"` reaches native without error but draws no visibly different text in the
   default font; unchecked. The tests run RN's own converters too: `vitest.config.ts`
   parses their Flow with RN's parser plugin and turns their `require`s into imports. The
   release bundle stays React-free (`pnpm check:bundle`).
   - Alternative: turn on `enableNativeCSSParsing` with the feature flags we already override,
     and send the raw values. That's less JS, but the flag is experimental and would drop the
     JS fallback for every app.
3. **`StyleSheet`** in `@solid-native/core`. *Done* (`core/src/style.ts`): `create` (returns
   the same object, its styles frozen in dev), `flatten`, `compose`, `hairlineWidth`,
   `absoluteFill`, `absoluteFillObject`. Ours, not RN's module: RN's pulls in its style attribute
   table and the feature flags. `setStyleAttributePreprocessor` isn't there. It's for ports and
   types, not speed, and styles can go wherever reads best.
4. **`PlatformColor`** and `DynamicColorIOS`. *Done:* RN's own, from core. `processColor` hands
   their objects to RN's, which turns them into what native reads. On the emulator,
   `PlatformColor("@android:color/holo_green_dark")` and `PlatformColor("?attr/colorAccent", …)`
   (the theme's teal) draw. `DynamicColorIOS` throws off iOS, as RN's does.
5. **Typed styles.** *Done:* `ViewStyle`, `TextStyle` and `ImageStyle` are RN's types (they
   typecheck without React: only an animated-style type there reaches React), widened by
   `WithUIValues`: each key may instead be a UI value, and so may each `transform` entry's
   values. `View` and the other views take `StyleProp<ViewStyle>`, `Text` and `TextInput`
   `StyleProp<TextStyle>`, `Image` `StyleProp<ImageStyle>`.
   - A plain function passes the type (UI values are functions). The renderer warns once per
     key in dev when a style value is a function that isn't a UI value: a JS signal passed
     unread.
   - As in RN, a style object kept in a variable widens `"row"` to `string`, which the types
     then reject. `StyleSheet.create` (a `const` type parameter) or `as const` keeps the
     literals; the example's shared styles use `create` now.
6. **The environment as signals.** *Done* (`core/src/environment.ts`): `windowDimensions()`,
   `screenDimensions()`, `fontScale()` and `colorScheme()`, with `useWindowDimensions` and
   `useColorScheme` as aliases. They subscribe to RN's `Dimensions` and `Appearance` change
   events on first read, so Metro's inline requires can't make them miss one (as happened to
   `Keyboard`), and they skip changes that leave the values as they were. On the emulator
   (the example's "APIs" screen, `--es screen apis`):
   - `Appearance.setColorScheme("dark")` and the system's night mode (`cmd uimode night yes`)
     both switched `colorScheme()`, and the screen restyled in place.
   - `font_scale 1.3` set `fontScale()` to 1.3, and rotating swapped the window's width and
     height.
   - Safe-area insets need `react-native-safe-area-context`'s native module; they're left for
     the ecosystem wrappers.
7. **The imperative APIs from core.** *Done* (`core/src/apis.ts`): `Platform`, `PixelRatio`,
   `Dimensions`, `Appearance`, `I18nManager`, `AppState`, `BackHandler`, `Linking`, `Alert`,
   `Vibration`, `Share`, `ToastAndroid`, `PermissionsAndroid`, with RN's types. Each is a proxy
   that loads RN's module on first use, as RN's index does: core doesn't run native module
   lookups at load, and the Node tests never load them. On the emulator, in debug and release:
   - `Alert.alert` with two buttons showed the dialog, and OK's `onPress` ran.
   - `ToastAndroid.show` showed the toast.
   - `Vibration.vibrate(80)` played 80 ms (Android's vibrator log), once the manifest declared
     `android.permission.VIBRATE`. Without it, Android throws, as in any RN app.
   - `Share.share` opened Android's chooser and resolved `sharedAction` after Back (RN's
     Android behavior).
   - `Linking.canOpenURL("https://…")` was false until the manifest declared a `<queries>`
     intent for `https` (Android 11's package visibility, as in any RN app), then true.
     `Linking.openSettings` opened Settings.
   - `AppState` went `active → background → active` around Settings. Right after launch, the
     release build also reported `active` twice: RN's `AppState` forwards native's events
     without dropping repeats.
   - `PermissionsAndroid.check(CAMERA)` resolved `false`.
8. **No effect for a prop that reads nothing.** In `applyProps`, if the first run of the
   dynamic props reads no signal, keep the values and drop the effect. Measure with the
   1,000-row benchmark (`list-create-1k`, `list-clear-1k`); keep it only if it helps.
9. **Convert a style object once.** A `WeakMap` from a style object to its converted values,
   so a shared style (hoisted, or from `StyleSheet.create`) is converted once rather than per
   mount. Measure the same way; keep it only if it helps.
10. **Docs.** This page becomes the reference, with the results. Update components.md's
    "Not here yet" and parity.md.

## Decisions

### Converting in JS vs native CSS parsing

Recommended: JS converters (step 2). This is what every RN 0.88 app runs, and it's testable
in Node.

Alternative: native parsing (`enableNativeCSSParsing`). It's less JS per prop, but
experimental, and it's a per-app native flag.

### `StyleSheet` as identity vs as a cache

Recommended: identity (step 3). It's simple, and the same as RN today. A cache keyed by object
identity (step 9) speeds up shared objects whether or not they went through `create`.

Alternative: `create` returns pre-converted styles. Faster for its own styles, but those
values are no longer the objects the app wrote, which matters to devtools, to `flatten`, and
to code that reads a style back.

### Signals vs hooks for the environment

Recommended: signals (step 6). `windowDimensions().width` in a style updates just that view.
The `use*` names are aliases for ports. In Solid, a "hook" is just a function call.

Alternative: RN's hook names only. That's the same code, but it hides that the result is
tracked.
