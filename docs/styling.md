# Styling

How styles get from a component to Fabric, and how they compare with React Native's
`StyleSheet`. Built and checked on the Android emulator; iOS isn't built. The plan below
records each step as it landed.

## In short

```tsx
import { colorScheme, PlatformColor, StyleSheet, Text, View, windowDimensions } from "@solid-native/core";

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, boxShadow: "0 2px 6px rgba(0,0,0,0.2)" },
  title: { fontWeight: "600", color: PlatformColor("?attr/colorAccent") },
});

<View style={[styles.card, { backgroundColor: colorScheme() === "dark" ? "#222" : "white" }]}>
  <Text style={[styles.title, { fontSize: windowDimensions().width > 600 ? 22 : 18 }]}>Hi</Text>
</View>;
```

- Style keys and values are RN's, CSS-like strings included (`boxShadow`, `filter`,
  `backgroundImage` gradients, `transform: "rotate(20deg)"`, `aspectRatio: "16/9"`): the
  renderer converts them with RN's own converters. Types are RN's `ViewStyle`, `TextStyle` and
  `ImageStyle`, where any value may also be a UI value from @solid-native/animated.
- `StyleSheet` is RN's API. Styles can go wherever reads best: a component runs once, so an
  inline object isn't rebuilt on updates. A sheet's styles are free to use in JSX (the Babel
  preset makes them static: no effect per element), and so are inline literals.
- The environment is signals: `windowDimensions()`, `fontScale()`, `colorScheme()`. A style
  that reads one updates, in place, when it changes; nothing else runs.
- RN's imperative APIs come from core: `Alert`, `Linking`, `Share`, `Vibration`, `AppState`,
  `Appearance`, `Dimensions`, `PixelRatio`, `Platform`, `ToastAndroid`, `PermissionsAndroid`,
  `I18nManager`, `BackHandler`.
- Safe areas come from react-native-safe-area-context's native side, wrapped in core:
  `SafeAreaView` (`edges`, `mode`), `SafeAreaProvider`, and `safeAreaInsets()` as a signal.
- Not here: theming beyond the signals (a `createStyles` layer is a possible next step).

## Where it started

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

### Hoisted styles cost an effect

The JSX compiler can't tell whether `styles.box` is reactive (a member expression can read a
store), so `style={styles.box}` compiles to a getter, and `applyProps` makes an effect for it.
That effect never runs again. `style={{ padding: 8 }}` compiles to a plain value and costs no
effect. So hoisting a style, as RN recommends, cost one effect per element. Measured (step 8):
1,000 rows of three views took about 16 ms more to create and 2.5 ms more to clear with
`StyleSheet.create` styles than with inline literals. The Babel preset now removes that cost.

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
   table and the feature flags. It's for ports and types, not speed, and styles can go wherever
   reads best. `setStyleAttributePreprocessor` came later (see "After the plan").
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
   - Safe-area insets came later, from react-native-safe-area-context ("Safe areas" below).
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
8. **No effect for a style that can't change.** *Done, at compile time* (`static-styles.cjs`
   in @solid-native/babel-preset). The benchmark has `sheet-create-clear`, the
   `list-create-clear` rows with `StyleSheet.create` styles. Flush, three alternating runs
   each on one release build:

   | flush, ms | inline literals | sheet |
   |---|---|---|
   | create 1,000 rows, before | 80, 64, 77 | 86, 87, 97 |
   | create 1,000 rows, after | 80, 74, 81 | 66, 62, 62 |
   | clear, before | 11.7–12.5 | 14.3–14.8 |
   | clear, after | 11.9–12.2 | 11.9–12.1 |

   The plugin moves `styles.row` (and arrays of a sheet's styles) to a module-level `const`
   after the sheet, and the attribute names that; Solid's compiler passes an identifier as a
   value, so there's no getter and no effect. It only does so for a module-level `const`
   assigned once from `StyleSheet.create` imported from @solid-native/core. A sheet imported
   from another file isn't seen (Babel compiles a file at a time) and still costs its effect.
   - Solid's `/*@static*/` marker says the same, but its compiler drops markers inside nested
     JSX it hasn't compiled yet: a `<For>`'s row, where list styles are. Tried first; the
     benchmark didn't move.
   - The runtime version planned here (drop the effect when its first run reads no signal)
     needs to know what an effect read: Solid 2 keeps that in internal fields (`_deps`) with
     no public API. Not done; it would also cover imported sheets.
9. **Convert colors once.** *Done, as a color cache.* A style's colors are a few strings parsed
   again on every mount, about 2.5 µs each on Hermes. `processColor` now keeps the last 512
   strings it converted (`renderer/src/props.ts`), cleared when full, for colors made per
   frame. The benchmark's `color-create-clear` is `sheet-create-clear` with four colors a row:
   before, its flush was 83, 86, 74 ms against 62, 61, 81 for the same rows without colors;
   with the cache, 72, 65, 63 against 62, 79, 60.
   - The `WeakMap` per style object planned here only works for objects that can't change, and
     `StyleSheet.create` freezes them only in dev; it wouldn't help inline literals either.
     The CSS-string keys (`boxShadow`, …) aren't cached: they're rare, and their converted
     values are arrays native might keep.
10. **Docs.** *Done:* this page, components.md, parity.md, benchmark.md ("Styles").

## After the plan

- **Unchanged keys skip conversion.** `setStyle` compares each key's value with the last
  style's before converting it. Before, `[styles.card, { opacity: o() }]` converted every key
  of `styles.card` again on each change, and the converted `boxShadow`, `filter` and
  `transform` were new arrays, so they were sent to native again too. The benchmark's
  `card-opacity` changes `opacity` on 200 views over a card style with those keys (median of
  30, three runs each, release build on the emulator):

  | ms | JS | flush | total |
  |---|---|---|---|
  | before | 21.5–21.8 | 17.2 | 41–44 |
  | after | 10.9–11.7 | 8.2–9.0 | 19.6–20.7 |

  `benchmarks/card-opacity-before-emulator.json` and `card-opacity-after-emulator.json`.
- **Mixed styles stay static.** In `[styles.card, { opacity: x }]` the Babel plugin now names
  `styles.card` alone, so Solid's compiler sees an array of an identifier and an object of
  identifiers and passes it as a value: no effect when `x` is a UI value or a constant. When
  the rest reads a signal there's still an effect, as there must be. A spread
  (`{ ...styles.card, opacity: x }`) always compiles to a getter, whatever its parts: prefer
  the array.
- **`StyleSheet.setStyleAttributePreprocessor(key, process)`** replaces the converter for a key
  (RN's converter, or the color conversion) for values set from then on
  (`setStyleProcessor` in `renderer/src/style.ts`).

### Safe areas

Core depends on react-native-safe-area-context (a peer dependency, as RNGH is: the app installs
it, so autolinking builds its native code). Only its native views and module are used; the JS
is core's (`core/src/safe-area.tsx`):

```tsx
<SafeAreaProvider>                        {/* once, at the root; and in a Modal that reads insets */}
  <App />
</SafeAreaProvider>

const insets = safeAreaInsets();          // below a provider
<View style={{ paddingTop: insets().top + 8 }} />
<SafeAreaView edges={["top"]} style={{ flex: 1 }} />   // native padding, no provider needed
```

- `safeAreaInsets()` and `safeAreaFrame()` are the nearest provider's signals: a style that
  reads one updates that view when the insets change, and nothing else runs. Equal insets
  don't notify. `useSafeAreaInsets()` and `useSafeAreaFrame()` give the current value, for
  ports.
- A provider starts from its parent's metrics, or at the root from the native module's
  `initialWindowMetrics()`, and renders its children at once. The library's provider renders
  nothing until native reports, unless given `initialMetrics`.
- Called with no owner (in a handler, a timer, after an `await`), `safeAreaInsets()` has no
  context to find its nearest provider in, and gives the root provider's live insets. Solid's
  `useContext` would throw there. Inside a `Modal`'s own provider those can differ: read them
  when the component is created.
- Outside any provider, `safeAreaInsets()` gives the window's insets at launch, which don't
  update, and warns in dev. The library throws.
- `SafeAreaView` replaces RN's (`RCTSafeAreaView`, deprecated in RN 0.81). Without `edges` it
  insets all four, as RN's did. It measures natively in the layout pass, so it doesn't jump a
  frame, and needs no provider.
- On the emulator (release): the APIs screen showed top 51.8 and bottom 24 (status and
  navigation bars) in portrait; rotated, left 51.8 (the cutout) and top 28.2, updated in
  place. The kit screen's full-screen `Modal` form, in a `SafeAreaView`, cleared both bars.
- Alternative: a provider around every surface (as the gesture root is), so insets work with
  no setup. It costs a native view on every surface, and a `Modal`'s window still needs its
  own. Not done; the explicit provider is what RN apps already write.

### Styles with animations

A UI value goes in any style key, next to anything else:
`[styles.card, { opacity: x, transform: [{ translateX: x }] }]`. The UI thread drives those keys;
the rest is sent as usual. Things to know:
- `transform` is one key. In `[{ transform: [{ scale: 2 }] }, { transform: [{ translateX: x }] }]`
  the second replaces the first, as in RN. Put the static parts in the animated array.
- The UI thread converts colors only. A UI memo that returns a transform string
  (`"rotate(45deg)"`), a `boxShadow` or a `filter` string reaches native unconverted; use the
  object forms (``[{ rotate: `${a()}deg` }]``). Porting RN's converters to worklets, as was done
  for colors (`animated/src/colors.ts`), would lift this.
- Once a key has held a UI value it stays with the UI thread (docs/animated.md, "Keys stay
  UI-owned").

### Later: sheets imported from another file

A sheet imported from another module still costs an effect per element (about 16 ms per 1,000
rows to create, 2.5 ms to clear; step 8): the plugin compiles one file and can't tell the
import is a sheet. The plan, when it's worth it:
- Hoist into the component, not the module: `const _styles_row = styles.row` as the first
  statement of the function that holds the JSX. Module-level consts of an import break on
  circular imports (the import isn't initialized yet when the module runs); inside the
  component it's read when the component runs, once per mount.
- Decide which imports are sheets by convention, since the plugin can't read the other file
  (Metro caches each file's transform on that file alone, so reading another would go stale):
  imports from `*.styles.ts` files, or a preset option listing modules or names.
- Or the runtime version (Decisions, "Static styles at compile time vs at runtime"), if Solid
  exposes whether a computation read anything.

## Decisions

### Converting in JS vs native CSS parsing

Recommended: JS converters (step 2). This is what every RN 0.88 app runs, and it's testable
in Node.

Alternative: native parsing (`enableNativeCSSParsing`). It's less JS per prop, but
experimental, and it's a per-app native flag.

### `StyleSheet` as identity vs as a cache

Chosen: identity (step 3). It's simple, and the same as RN today. The costs a cache would save
are handled elsewhere: the effect at compile time (step 8), colors by a string cache (step 9).

Alternative: `create` returns pre-converted styles. Faster for its own styles, but those
values are no longer the objects the app wrote, which matters to devtools, to `flatten`, and
to code that reads a style back.

### Static styles at compile time vs at runtime

Chosen: compile time (step 8). Free at runtime and visible in the compiled code, but it only
sees sheets in the same file.

Alternatives:
- At runtime, drop an effect whose first run read nothing. It covers every case (imported
  sheets, any member expression), at the cost of a check per element and a dependence on
  Solid's internals, until Solid exposes "did this computation read anything".
- Solid's `/*@static*/` marker, from the plugin. Doesn't survive nested JSX today (step 8).
- Follow imports across files (Tamagui's compiler does). More machinery than the remaining
  case is worth for now.

### Signals vs hooks for the environment

Recommended: signals (step 6). `windowDimensions().width` in a style updates just that view.
The `use*` names are aliases for ports. In Solid, a "hook" is just a function call.

Alternative: RN's hook names only. That's the same code, but it hides that the result is
tracked.
