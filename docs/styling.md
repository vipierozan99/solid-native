# Styling

How styles get from a component to Fabric, and how they compare with React Native's. Also RN's
imperative APIs, the environment as signals, and safe areas, which core provides alongside.
Built and checked on the Android emulator; iOS isn't built.

## In short

```tsx
import { colorScheme, PlatformColor, StyleSheet, Text, View, windowDimensions } from "@vipierozan99/solid-native-core";

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, boxShadow: "0 2px 6px rgba(0,0,0,0.2)" },
  title: { fontWeight: "600", color: PlatformColor("?attr/colorAccent") },
});

<View style={[styles.card, { backgroundColor: colorScheme() === "dark" ? "#222" : "white" }]}>
  <Text style={[styles.title, { fontSize: windowDimensions().width > 600 ? 22 : 18 }]}>Hi</Text>
</View>;
```

- Style keys and values are RN's, CSS-like strings included. Types are RN's `ViewStyle`,
  `TextStyle` and `ImageStyle`, where any value may also be a UI value from
  @vipierozan99/solid-native-animated.
- `StyleSheet` is RN's API. A component runs once, so an inline object isn't rebuilt on updates;
  put styles wherever reads best. A sheet's styles in the same file cost nothing per element.
- The environment is signals: `windowDimensions()`, `screenDimensions()`, `fontScale()`,
  `colorScheme()`, `screenReaderEnabled()`, `reduceMotionEnabled()`. A style that reads one updates in place when it changes; nothing else runs.
- RN's imperative APIs come from core: `Alert`, `Linking`, `Share`, `Vibration`, `AppState`,
  `Appearance`, `Dimensions`, `PixelRatio`, `Platform`, `ToastAndroid`, `PermissionsAndroid`,
  `I18nManager`, `BackHandler`, `Clipboard`, `AccessibilityInfo`.
- Safe areas come from react-native-safe-area-context's native side: `SafeAreaView`,
  `SafeAreaProvider`, `safeAreaInsets()`.
- Not here: theming beyond the signals.

## How a style reaches native

- `style` takes an object, an array or a falsy value. The renderer flattens it, compares it key
  by key with the last style (`setStyle` in `packages/renderer/src/host.ts`), and converts and
  sends only the keys that changed. A value read from a signal updates only that view.
- **Conversions.** RN's view config converts some keys in JS before native
  (`ReactNativeStyleAttributes.js`), unless `enableNativeCSSParsing` is on (off by default in
  0.88). The renderer runs RN's own converters for them (`toNativeStyleValue` in
  `renderer/src/props.ts`, converters in `renderer/src/style.ts`, deep-imported, React-free):

  | Key | Example |
  |---|---|
  | `boxShadow` | `"0 2px 4px #0003"` |
  | `filter` | `"blur(4px)"` |
  | `backgroundImage` | `"linear-gradient(#fff, #000)"` |
  | `backgroundSize`, `backgroundPosition`, `backgroundRepeat` | |
  | `transform` | `"rotate(45deg) scale(2)"` |
  | `transformOrigin` | `"top left"` |
  | `aspectRatio` | `"16/9"` |
  | `fontVariant` | `"small-caps"` |
  | `fontVariationSettings` | always converted |

  Without them, the string forms crashed the view manager (`String cannot be cast to
  ReadableArray`). The example's "Styles" screen (`--es screen styles`) draws each one. Unchecked:
  `fontVariant: "small-caps"` reaches native without error but draws no different text in the
  default font. The tests run RN's converters too: `vitest.config.ts` parses their Flow.
- **Colors** become ARGB ints (`processColor` in `renderer/src/props.ts`), with a cache of the
  last 512 strings (cleared when full): parsing is about 2.5 µs a color on Hermes. The CSS-string
  keys aren't cached: they're rare, and native might keep their arrays.
- **`StyleSheet.setStyleAttributePreprocessor(key, process)`** replaces the converter for a key
  for values set from then on (`setStyleProcessor` in `renderer/src/style.ts`).

### Static styles

The JSX compiler can't tell whether `styles.box` is reactive (a member expression can read a
store), so `style={styles.box}` compiles to a getter, and the component makes an effect for it
that never runs again. `style={{ padding: 8 }}` compiles to a plain value. So hoisting a style, as
RN recommends, cost an effect per element: about 16 ms more per 1,000 rows to create and 2.5 ms
to clear (docs/benchmark.md, "Decisions the renderer benchmark drove").

The Babel preset's `static-styles.cjs` removes that cost. It moves `styles.row` (and arrays of a
sheet's styles) to a module-level `const` after the sheet, and the attribute names that; Solid's
compiler passes an identifier as a value. In `[styles.card, { opacity: x }]` it names
`styles.card` alone, so the array stays static when `x` is a UI value or a constant. It applies
only to a module-level `const` assigned once from `StyleSheet.create` imported from
@vipierozan99/solid-native-core.

- A sheet imported from another file isn't seen (Babel compiles one file at a time) and still
  costs its effect.
- A spread (`{ ...styles.card, opacity: x }`) always compiles to a getter: prefer the array.

## StyleSheet, PlatformColor, types

- `StyleSheet` (`core/src/style.ts`): `create` (returns the same object, its styles frozen in
  dev), `flatten`, `compose`, `hairlineWidth`, `absoluteFill`, `absoluteFillObject`,
  `setStyleAttributePreprocessor`. Ours, not RN's module, which pulls in its style attribute
  table and the feature flags.
- `PlatformColor` and `DynamicColorIOS` are RN's own. `processColor` hands their objects to RN's.
  On the emulator `PlatformColor("@android:color/holo_green_dark")` and
  `PlatformColor("?attr/colorAccent", …)` draw. `DynamicColorIOS` throws off iOS, as RN's does.
- `ViewStyle`, `TextStyle` and `ImageStyle` are RN's types (they typecheck without React),
  widened by `WithUIValues` so each key, and each `transform` entry's values, may be a UI value.
  `View` takes `StyleProp<ViewStyle>`, `Text` and `TextInput` `StyleProp<TextStyle>`, `Image`
  `StyleProp<ImageStyle>`.
  - A plain function passes the type (UI values are functions). In dev the renderer warns once
    per key when a style value is a function that isn't a UI value: a JS signal passed unread.
  - As in RN, a style object kept in a variable widens `"row"` to `string`. `StyleSheet.create`
    (a `const` type parameter) or `as const` keeps the literals.

## Styles with animations

A UI value goes in any style key, next to anything else:
`[styles.card, { opacity: x, transform: [{ translateX: x }] }]`. The UI thread drives those
keys; the rest is sent as usual.
- `transform` is one key. In `[{ transform: [{ scale: 2 }] }, { transform: [{ translateX: x }] }]`
  the second replaces the first, as in RN. Put the static parts in the animated array.
- The UI thread converts colors only. A UI memo that returns a transform string, a `boxShadow` or
  a `filter` string reaches native unconverted; use the object forms
  (``[{ rotate: `${a()}deg` }]``). Porting RN's converters to worklets, as was done for colors
  (`animated/src/colors.ts`), would lift this.
- Once a key has held a UI value it stays with the UI thread (docs/animated.md, "Keys stay
  UI-owned").

## The environment as signals

`core/src/environment.ts`: `windowDimensions()`, `screenDimensions()`, `fontScale()` and
`colorScheme()`, with `useWindowDimensions` and `useColorScheme` as aliases for ports. They
subscribe to RN's `Dimensions` and `Appearance` change events on first read, so Metro's inline
requires can't make them miss one, and they skip changes that leave the values as they were.

Checked on the emulator (the "APIs" screen, `--es screen apis`): `Appearance.setColorScheme("dark")`
and the system's night mode both switched `colorScheme()`, and the screen restyled in place;
`font_scale 1.3` set `fontScale()`; rotating swapped the window's width and height.

## Imperative APIs

`core/src/apis.ts`: `Platform`, `PixelRatio`, `Dimensions`, `Appearance`, `I18nManager`,
`AppState`, `BackHandler`, `Linking`, `Alert`, `Vibration`, `Share`, `ToastAndroid`,
`PermissionsAndroid`, with RN's types. Each is a proxy that loads RN's module on first use, as
RN's index does, so core runs no native module lookups at load and the Node tests never load
them. The React-free `react-native` shim also serves `import { Alert } from "react-native"`
(docs/dx.md, "Libraries").

Checked on the emulator, debug and release: `Alert.alert` with two buttons (OK's `onPress` ran),
`ToastAndroid.show`, `Vibration.vibrate(80)`, `Share.share` (resolved `sharedAction` after
Back), `Linking.canOpenURL` and `Linking.openSettings`, `AppState` around Settings,
`PermissionsAndroid.check`. As in any RN app, `Vibration` needs `android.permission.VIBRATE` in
the manifest, and `Linking.canOpenURL("https://…")` a `<queries>` intent for `https` (Android
11's package visibility). RN's `AppState` forwards native's events without dropping repeats, so
the release build reported `active` twice right after launch.

`Clipboard` (`getString`, `setString`) is RN's, which RN deprecates for
@react-native-clipboard/clipboard; its native module is still in RN. `AccessibilityInfo`
(`core/src/accessibility-info.ts`) has RN's API on Android's module, written again because RN's
imports its React renderer; its `sendAccessibilityEvent(node, "focus")` takes a host node (a
`ref`). `screenReaderEnabled()` and `reduceMotionEnabled()` are the same settings as signals,
kept current by native's change events.

Accessibility props: RN's (`accessibilityLabel`, `accessibilityState`, …) go to native as they
are; the web-style ones (`aria-*`, `role`, `id`, `tabIndex`) are mapped to them as RN maps them,
once in the renderer for every component (`renderer/src/aria.ts`). An `aria-*` prop wins over
the prop it stands for, which comes back when the aria one goes.

iOS: RN's iOS `AccessibilityInfo` is a different module (`AccessibilityManager`, with bold
text, reduce transparency and announcement-finished); the iOS-only queries here resolve `false`.
That module works without React, so iOS needs only its branch written.

## Safe areas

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

- `safeAreaInsets()` and `safeAreaFrame()` are the nearest provider's signals. Equal insets don't
  notify. `useSafeAreaInsets()` and `useSafeAreaFrame()` give the current value, for ports.
- A provider starts from its parent's metrics, or at the root from the native module's
  `initialWindowMetrics()`, and renders its children at once. The library's provider renders
  nothing until native reports, unless given `initialMetrics`.
- With no owner (a handler, a timer, after an `await`), `safeAreaInsets()` can't find its nearest
  provider and gives the root provider's live insets. Inside a `Modal`'s own provider those can
  differ: read them when the component is created.
- Outside any provider, `safeAreaInsets()` gives the window's insets at launch, which don't
  update, and warns in dev. The library throws.
- `SafeAreaView` replaces RN's (deprecated in RN 0.81). Without `edges` it insets all four sides.
  It measures natively in the layout pass, so it doesn't jump a frame.
- On the emulator (release): the APIs screen showed top 51.8 and bottom 24 in portrait; rotated,
  left 51.8 (the cutout) and top 28.2, updated in place. The kit screen's full-screen `Modal` in a
  `SafeAreaView` cleared both bars.

## Decisions

### Converting in JS, not native CSS parsing

Chosen: RN's JS converters. It's what every RN 0.88 app runs, and it's testable in Node.

Alternative: turn on `enableNativeCSSParsing` with the feature flags we already override, and send
the raw values. Less JS per prop, but experimental, and a per-app native flag that drops the JS
fallback.

### `StyleSheet` as identity, not a cache

Chosen: `create` returns the app's objects, as RN does today. The costs a cache would save are
handled elsewhere: the effect at compile time, colors by a string cache.

Alternatives:
- `create` returns pre-converted styles. Faster for its own styles, but the values are no longer
  the objects the app wrote, which matters to devtools, to `flatten`, and to code that reads a
  style back.
- A `WeakMap` of converted colors per style object. Only safe for objects that can't change, and
  `create` freezes them only in dev; it wouldn't help inline literals either.

### Static styles at compile time, not at runtime

Chosen: the Babel plugin. Free at runtime and visible in the compiled code, but it only sees
sheets in the same file.

Alternatives:
- At runtime, drop an effect whose first run read nothing. It covers every case (imported sheets,
  any member expression), but Solid 2 keeps what an effect read in internal fields (`_deps`) with
  no public API.
- Solid's `/*@static*/` marker, from the plugin. Its compiler drops markers inside nested JSX it
  hasn't compiled yet (a `<For>`'s row, where list styles are). Tried first; the benchmark didn't
  move.
- Follow imports across files, as Tamagui's compiler does. More machinery than the remaining
  case is worth.

Later, for sheets imported from another file: hoist into the component (`const _styles_row =
styles.row` as the first statement of the function with the JSX; module-level consts of an
import break on circular imports), and decide which imports are sheets by convention (imports
from `*.styles.ts`, or a preset option), since Metro caches each file's transform on that file
alone.

### Signals for the environment, with hook names as aliases

Chosen: signals. `windowDimensions().width` in a style updates just that view. The `use*` names
are aliases for ports; in Solid a "hook" is a function call.

Alternative: RN's hook names only. Same code, but it hides that the result is tracked.

### An explicit `SafeAreaProvider`

Chosen: the app writes it, as RN apps already do.

Alternative: a provider around every surface (as the gesture root is), so insets work with no
setup. It costs a native view on every surface, and a `Modal`'s window still needs its own.

### Not imitating RN's styling libraries

Unistyles 3 keeps styles in C++ to update the shadow tree without re-rendering; Tamagui compiles
styled components away; RN's advice to hoist styles avoids a new object per render. Solid gets
these for free: a component runs once, a style that reads a signal updates only the views that
read it. What's left is compatibility with RN's keys and APIs, and the environment as signals.
