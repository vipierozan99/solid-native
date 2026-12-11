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

- Style keys, values and types (`ViewStyle`, `TextStyle`, `ImageStyle`) are RN's, CSS-like
  strings included. Any value may also be a UI value from @vipierozan99/solid-native-animated.
- A component runs once, so an inline style object isn't rebuilt on updates; put styles wherever
  reads best. A `StyleSheet.create` sheet's styles used in the same file cost nothing per element.
- The environment is signals (`windowDimensions()`, `colorScheme()`, …). A style that reads one
  updates in place when it changes; nothing else runs.
- RN's imperative APIs (`Alert`, `Linking`, `Platform`, …) and safe areas come from core.

## How a style reaches native

`style` takes an object, an array or a falsy value. The renderer flattens it, compares it key by
key with the last style, and converts and sends only the keys that changed (`setStyle` in
`packages/renderer/src/host.ts`). A value read from a signal updates only that view.

**Conversions.** Some keys must be converted in JS before native, as RN's view config does. The
renderer runs RN's own converters (React-free, in `renderer/src/style.ts`) for `boxShadow`
(`"0 2px 4px #0003"`), `filter` (`"blur(4px)"`), `backgroundImage`
(`"linear-gradient(#fff, #000)"`) and the other `background*` keys, `transform`
(`"rotate(45deg) scale(2)"`), `transformOrigin` (`"top left"`), `aspectRatio` (`"16/9"`),
`fontVariant` and `fontVariationSettings`. Native expects the converted forms: a raw string fails
in the view manager (`String cannot be cast to ReadableArray`). The example's "Styles" screen
(`--es screen styles`) draws each one.

**Colors** become ARGB ints, through a cache of the last 512 strings (parsing costs about 2.5 µs
a color on Hermes). `StyleSheet.setStyleAttributePreprocessor(key, process)` replaces a key's
converter for values set from then on.

### Static styles

The JSX compiler can't tell whether `styles.box` is reactive (a member expression can read a
store), so `style={styles.box}` compiles to a getter, and the component makes an effect for it
that never runs again: about 16 ms more per 1,000 rows (docs/benchmark.md, "What keeps the
renderer fast"). `style={{ padding: 8 }}` compiles to a plain value.

The Babel preset's `static-styles.cjs` removes that cost: it moves `styles.row` (and arrays of a
sheet's styles) to a module-level `const`, which Solid's compiler passes as a value. In
`[styles.card, { opacity: x }]` it names `styles.card` alone, so the array stays static. It
applies to a module-level `const` assigned once from `StyleSheet.create` imported from
@vipierozan99/solid-native-core. Gotchas:

- A sheet imported from another file isn't seen (Babel compiles one file at a time) and still
  costs its effect.
- A spread (`{ ...styles.card, opacity: x }`) always compiles to a getter: use an array.

## StyleSheet, PlatformColor, types

- `StyleSheet`: `create` (returns the same object, frozen in dev), `flatten`, `compose`,
  `hairlineWidth`, `absoluteFill`, `absoluteFillObject`, `setStyleAttributePreprocessor`.
- `PlatformColor` and `DynamicColorIOS` are RN's own:
  `PlatformColor("@android:color/holo_green_dark")` and `PlatformColor("?attr/colorAccent", …)`
  draw. `DynamicColorIOS` throws off iOS, as RN's does.
- `View` takes `StyleProp<ViewStyle>`, `Text` and `TextInput` `StyleProp<TextStyle>`, `Image`
  `StyleProp<ImageStyle>`, widened so each key (and each `transform` entry) may be a UI value.
  - UI values are functions, so a plain function passes the type. In dev the renderer warns once
    per key when it gets a function that isn't a UI value: usually a signal passed unread
    (`opacity: visible` for `opacity: visible()`).
  - As in RN, a style object kept in a variable widens `"row"` to `string`. `StyleSheet.create`
    or `as const` keeps the literals.

## Styles with animations

A UI value goes in any style key, next to anything else:
`[styles.card, { opacity: x, transform: [{ translateX: x }] }]`. The UI thread drives those keys;
the rest is sent as usual.

- `transform` is one key: in `[{ transform: [{ scale: 2 }] }, { transform: [{ translateX: x }] }]`
  the second replaces the first, as in RN. Put the static parts in the animated array.
- The UI thread converts colors only. A UI memo that returns a transform string, a `boxShadow` or
  a `filter` string reaches native unconverted; use the object forms
  (``[{ rotate: `${a()}deg` }]``).
- Once a key has held a UI value it stays with the UI thread (docs/animated.md, "Keys stay
  UI-owned").

## The environment as signals

`windowDimensions()`, `screenDimensions()`, `fontScale()`, `colorScheme()`,
`screenReaderEnabled()` and `reduceMotionEnabled()`, with `useWindowDimensions` and
`useColorScheme` as aliases for ports. They follow RN's `Dimensions` and `Appearance` events
(the last two, native's accessibility events) and skip changes that leave the values as they
were. On the "APIs" screen (`--es screen apis`),
switching to dark mode restyles in place and rotating swaps the window's width and height.

## Imperative APIs

`Platform`, `PixelRatio`, `Dimensions`, `Appearance`, `I18nManager`, `AppState`, `BackHandler`,
`Linking`, `Alert`, `Vibration`, `Share`, `ToastAndroid`, `PermissionsAndroid`, `Clipboard` and
`AccessibilityInfo`, from core with RN's types. RN's modules load on first use, so core does no
native lookups at load; `AccessibilityInfo` is core's own, on Android's module, because RN's
imports its React renderer. `import { Alert } from "react-native"` works too, through the
React-free `react-native` shim (docs/dx.md, "Libraries").

Gotchas, as in any RN app:

- `Vibration` needs `android.permission.VIBRATE` in the manifest.
- `Linking.canOpenURL("https://…")` needs a `<queries>` intent for `https` (Android 11's package
  visibility).
- `AppState` can report `active` twice right after launch (RN forwards native's events as they
  are).
- `Clipboard` is RN's, which RN deprecates in favor of @react-native-clipboard/clipboard.
- `AccessibilityInfo.sendAccessibilityEvent(node, "focus")` takes a host node (a `ref`).

Accessibility props: RN's (`accessibilityLabel`, `accessibilityState`, …) go to native as they
are; the web-style ones (`aria-*`, `role`, `id`, `tabIndex`) are mapped to them as RN does, for
every component. An `aria-*` prop wins over the prop it stands for.

iOS: RN's iOS `AccessibilityInfo` is a different module (`AccessibilityManager`); the iOS-only
queries here resolve `false`. That module works without React, so iOS needs only its branch
written.

## Safe areas

Core uses react-native-safe-area-context's native views and module (a peer dependency, so the app
installs it and autolinking builds it); the JS is core's:

```tsx
<SafeAreaProvider>                        {/* once, at the root; and in a Modal that reads insets */}
  <App />
</SafeAreaProvider>

const insets = safeAreaInsets();          // below a provider
<View style={{ paddingTop: insets().top + 8 }} />
<SafeAreaView edges={["top"]} style={{ flex: 1 }} />   // native padding, no provider needed
```

- `safeAreaInsets()` and `safeAreaFrame()` are the nearest provider's signals.
  `useSafeAreaInsets()` and `useSafeAreaFrame()` give the current value, for ports.
- A provider renders its children at once, starting from its parent's metrics or, at the root,
  the native module's initial ones (the library's renders nothing until native reports).
- **Read insets when the component is created.** With no owner (a handler, a timer, after an
  `await`), `safeAreaInsets()` can't find its nearest provider and gives the root's insets, which
  differ inside a `Modal`'s own provider.
- Outside any provider, `safeAreaInsets()` gives the window's insets at launch, which don't
  update, and warns in dev.
- `SafeAreaView` is the library's (RN deprecates its own). Without `edges` it insets all four
  sides. It measures natively in the layout pass, so it doesn't jump a frame.

## Why it's built this way

- **Signals instead of styling libraries.** Unistyles, Tamagui's compiler and RN's advice to
  hoist styles all avoid work that a re-render would repeat. A Solid component runs once and a
  style that reads a signal updates only its views, so what's left is compatibility with RN's keys
  and APIs.
- **Converting in JS, not native CSS parsing.** RN's JS converters are what every RN 0.88 app
  runs, and they're testable in Node. `enableNativeCSSParsing` is experimental and drops the JS
  fallback.
- **`StyleSheet.create` returns the app's objects**, as RN's does, not pre-converted styles: code
  that reads a style back, `flatten` and devtools get what the app wrote. The costs a cache would
  save are handled at compile time (the effect) and by the color cache.
- **Static styles at compile time.** The Babel plugin is free at runtime but sees only sheets in
  the same file. Solid 2 has no public API to drop an effect that read nothing, and Solid's
  `/*@static*/` marker is lost inside nested JSX (a `<For>`'s row).
- **An explicit `SafeAreaProvider`**, as RN apps already write. One around every surface would
  cost a native view per surface, and a `Modal` would still need its own.
