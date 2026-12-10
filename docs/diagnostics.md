# Diagnostics

In dev builds, Solid 2 reports common reactivity mistakes as diagnostics: a code
(`STRICT_READ_UNTRACKED`), a message, the component path, and a link to its docs. Solid Native
adds its own, for mistakes that only show up on the native side: a color native can't read, a
list that doesn't virtualize. Both go to the same place, the Console (logcat, RN DevTools), and
to `OBSERVE.diagnostics` (from `solid-js`), which tests and tools can read. Nothing is drawn on
the device: the dev overlay is for errors.

Release builds have none of this: Solid's production build reports nothing, and the renderer's
checks are behind `__DEV__`.

## Plan

Status: done. Each item was committed on its own.

1. **A channel for our own warnings.** `devWarn` (renderer) sends a diagnostic with an `SN_`
   code through `OBSERVE.diagnostics.emit`, so it reaches the same subscribers as Solid's. It
   prints it like Solid does (message, component path, location, a link to this page), once
   per code and key. The ad-hoc `console.warn`s in the packages move to it.
2. **Component names and source locations.** `@solidjs/babel-plugin` gives `createComponent`
   the tag and its `file:line:col` only in DOM and SSR output, not universal. A pass in the
   babel preset (and the Vitest plugin) adds them, and the renderer's `createComponent` passes
   them on. Warnings then end with `at src/App.tsx:18:3`.
3. **Named prop bindings.** The effect that writes a native view's props is named by what it
   writes (`RCTView.style, onPress`), so a warning raised inside it says which prop.
4. **~~Warnings in the dev overlay~~** (dropped). A badge on the device counted them and opened
   them in the overlay. Dropped: the Console and RN DevTools are where warnings are read, and
   a badge drawn over the app takes its taps (it sat on a bottom tab bar's first tab, and broke
   the tabs e2e test). See "Where they show".
5. **Invalid colors** (`SN_INVALID_COLOR`): a color string native can't read becomes nothing.
6. **Event handlers that aren't functions** (`SN_HANDLER_NOT_FUNCTION`): `onPress={save()}`.
7. **Style keys React Native doesn't know** (`SN_UNKNOWN_STYLE_KEY`): Fabric drops them, so a
   typo does nothing. Checked against RN's list of style keys. Props in general can't be
   checked the same way: see "Not checked" below.
8. **A prop written from JS on every frame** (`SN_PROP_EVERY_FRAME`): an animation driven by a
   signal; `createUIMemo` runs it on the UI thread.
9. **A list that doesn't virtualize** (`SN_LIST_NOT_VIRTUALIZED`): a list that renders every
   row because it isn't height-limited, typically inside a ScrollView that scrolls the same way.
10. **Layout checks**: a pressable smaller than the platform's minimum touch target
    (`SN_SMALL_TOUCH_TARGET`, advisory), an `Image` from a URI with no size (`SN_IMAGE_NO_SIZE`).
11. **A TextInput given `value`** (`SN_TEXT_INPUT_VALUE`): React Native's controlled input, which
    this TextInput doesn't have (textinput.md, "No `value`").
12. **A ScrollView laid out by `style`** (`SN_SCROLL_VIEW_CHILD_LAYOUT`): `alignItems` or
    `justifyContent` in `style`, which RN refuses with an invariant.
13. **A list prop under React Native's name** (`SN_RN_PROP_NAME`): `keyExtractor`,
    `ListHeaderComponent`, `renderSectionHeader`… on `List` or `SectionList`, which take them
    under other names and would ignore these.
14. **Tests**: `@vipierozan99/solid-native-testing` collects diagnostics during a test; the repo's tests
    fail on unexpected ones.

## Reading one

```
[SN_NO_SAFE_AREA_PROVIDER] Safe-area insets read outside a SafeAreaProvider: they're the window's at launch and won't update. Put a SafeAreaProvider at the root.
  in <App> › <Header>
  at src/Header.tsx:12:5
[SN_NO_SAFE_AREA_PROVIDER] what it means and how to fix it: https://vipierozan99.github.io/solid-native/guide/diagnostics/#sn_no_safe_area_provider
```

The second line is the component path, outermost first; the third, where the innermost
component is written (dev builds compile each component call with its tag and location:
`@vipierozan99/solid-native-babel-preset`'s `source-names.cjs`). Solid's own warnings get both too. A warning raised while a native prop is written ends its
path with the view and the prop: `in <Card> › <View> › RCTView.style`. Each warning is printed once per code
and value (one per bad color, not one per render). The link is printed the first time a code
shows up.

`devWarn(code, message, options)` (renderer) is how a package reports one. In a test,
`OBSERVE.diagnostics.capture()` collects them:

```ts
import { OBSERVE } from "solid-js";
const capture = OBSERVE!.diagnostics.capture();
render(() => <Screen />);
expect(capture.stop()).toEqual([]);
```

`@vipierozan99/solid-native-testing`'s Vitest plugin does this for every test with
`solidNative({ diagnostics: "fail" })`: a test that raises a warning it didn't allow with
`allowDiagnostics(code)` fails (testing.md). This repo's tests and new apps run that way.

On a device, `apps/example/e2e/diagnostics.e2e.ts` (testing.md, L3) checks the ones that need
real layout and frames: each code from a scenario in `DiagnosticsDemo.tsx`, located at its JSX;
the same views done right raise nothing; and the playground's demos raise no warning.

## Where they show

In the Console only: logcat (`adb logcat -s ReactNativeJS`) and RN DevTools' Console. Since RN
0.77 the console isn't forwarded to Metro's terminal. Warnings print with `console.warn`;
advisory ones (`info`) with `console.info`, so a Console filtered to warnings hides them. The dev
overlay doesn't show them: it's for errors, which stop the app, and anything drawn over the app
would cover it and take its taps. Applying an edit lets the code that warned warn again.

## Codes

Solid's own codes are documented at
[docs.solidjs.com](https://docs.solidjs.com/reference/solid-js/diagnostics/). These are Solid
Native's.

### SN_NO_OWNER

Something that lives on the native side (a UI value, a gesture's handler) was made with no
owner: after an `await`, in an event handler or a timer. Nothing disposes it, so it stays until
the app exits. Make it while the component is created, or inside a root. At a module's top level
it's fine, and not reported: it lives with the app.

### SN_NO_GESTURE_ROOT

A gesture, or a `<Text onPress>`, rendered with no gesture root view around it. On Android
nothing recognizes without one. The renderer puts every surface in one when it can load
`@vipierozan99/solid-native-gestures`; a window of your own needs a `GestureHandlerRootView`.

### SN_NO_SAFE_AREA_PROVIDER

Safe-area insets were read with no `SafeAreaProvider` above: they're the window's insets at
launch, and don't follow rotation or a resized window. Put a `SafeAreaProvider` at the root.

### SN_NO_KEYBOARD_PROVIDER

`keyboardHeight()` or `keyboardProgress()` was read with no `KeyboardProvider` mounted: they
stay 0. Put one at the root.

### SN_UNKNOWN_GESTURE_OPTION

A gesture was given an option its kind doesn't have (a typo, or one from another kind). It's
ignored.

### SN_UNMATCHED_LINK

A deep link reached a `<Stack>` or `<Tabs>` whose `linking.screens` has no path that matches it.

### SN_INVALID_SVG_PROP

An SVG prop that can't be read: a reference that isn't `url(#id)`, a length that isn't a number
or percentage, a `<Use href>` that isn't `#id`, a gradient stop with a bad color or offset. Also
an `SvgXml` filter primitive that isn't supported yet, which is left out.

### SN_INVALID_CANVAS_CHILD

Something that isn't a Skia element (text, a view) was put in a `<Canvas>`. It's skipped.

### SN_NO_NATIVE_VIEW

`requireNativeView` (Expo) found no view by that name in the module: the module isn't linked,
or the name is wrong.

### SN_STYLE_PROCESSOR_REPLACED

`setStyleProcessor` replaced another processor for the same style key. Two libraries set one,
and the last wins.

### SN_INVALID_COLOR

A color prop or style key got a value that isn't a color: a typo (`"blu"`), a CSS form RN
doesn't take, a `PlatformColor` that doesn't exist. Native gets nothing for it, as if it were
unset. RN's own color names and formats are those of `@react-native/normalize-colors`: names,
`#rgb[a]`, `#rrggbb[aa]`, `rgb[a]()`, `hsl[a]()`, `hwb()`, and integers.

### SN_HANDLER_NOT_FUNCTION

An event prop (`onPress`, `onLayout`, `onChangeText`) got something other than a function:
usually what calling the function returns, `onPress={save()}`, which runs `save` while
rendering and passes its result (a Promise, `undefined`). Nothing is called on the event. Pass
the function: `onPress={save}`, or `onPress={() => save(id)}`. `null`, `undefined` and `false`
mean "no handler" and aren't reported. A Pressable reports it when pressed, at the component.

### SN_UNKNOWN_STYLE_KEY

A style key that isn't one of React Native's: a typo (`backgroundColour`), CSS's spelling
(`margin-top`), or a web-only property (`transition`). Native drops it, as if unset. The warning
suggests the key it most likely meant. The list is RN's `ReactNativeStyleAttributes.js`.

### SN_STYLE_FUNCTION

A style value is a function that isn't a UI value: most likely a signal passed without reading
it, `opacity: opacity` for `opacity: opacity()`. Native gets nothing for it. A function is a
style value only when it's a UI value from `@vipierozan99/solid-native-animated`.

### SN_PROP_EVERY_FRAME

Advisory. A style key changed from JS on each frame for about a second (60 frames in a row): an
animation driven by a signal, or a style that follows an `onScroll` in JS. Each step waits on
JS and goes through a commit, so it drops frames whenever JS is busy. A UI value runs it on the
UI thread instead: `createUIMemo`, `withTiming`, `withSpring`, or an `onScrollUI` worklet from
`@vipierozan99/solid-native-animated` (docs/animated.md). A JS animation can be what you want (it's simple,
and short ones are fine), so this is a note, not a warning: it isn't printed to the console.

### SN_LIST_NOT_VIRTUALIZED

A `List` (or `SectionList`) laid out at more than one and a half screens along its scroll axis.
A list renders the rows in and near its visible part; a list that big wasn't given a size, so
it grew to hold its rows, and every row is in its "visible part": all are rendered, none
recycled. It looks right, and gets slow as the list grows. It's usually inside a `ScrollView`
that scrolls the same way, or in a parent sized by its content. Give the list a size
(`flex: 1` in a parent that has one), and move what scrolled around it into its `header` and
`footer`. A ScrollView inside another (nested scrolling) is fine: only a list needs a size of
its own.

### SN_IMAGE_NO_SIZE

An `Image` from a URI was laid out with no width or no height, so it doesn't show. React Native
doesn't size a view by a file it hasn't loaded: an image from a URI needs a width and a height
(or a width and an `aspectRatio`) in its style, or `width` and `height` in its source. A
bundled image (`require("./a.png")`) is sized by the file, and isn't reported. Dev listens to
each Image's layout for this.

### SN_TEXT_INPUT_VALUE

A `TextInput` got a `value` prop. It has none: native owns the text, and JS writes to it only on
purpose (docs/textinput.md, "No `value`, and JS writes as an explicit effect"), so the prop is
ignored. In place of RN's `value={v} onChangeText={setV}`:

- `defaultValue` for the text it starts with;
- `onChangeText` to follow what's typed;
- `onChangeUI` to refuse or rewrite a keystroke before it's drawn (`mask`, `filter`, `maxLength`);
- the ref's `setText(text)` (or `clear()`) to change it from JS, in an effect if it follows a
  signal.

### SN_SCROLL_VIEW_CHILD_LAYOUT

A `ScrollView`'s `style` has `alignItems` or `justifyContent`. A scroll view has one child, its
content view, which holds yours: these lay out that content view, so `alignItems: "center"`
shrinks it to its content's width and the children aren't laid out as meant. Put them in
`contentContainerStyle`, which styles the content view. React Native throws an invariant here;
Solid Native warns.

### SN_RN_PROP_NAME

A `List` or `SectionList` got a prop under FlatList's (or FlashList's, or SectionList's) name,
which it takes under another: `keyExtractor` is `key`, `ListHeaderComponent` is `header`,
`ListEmptyComponent` is `empty`, `ItemSeparatorComponent` is `separator`, `renderSectionHeader`
is `sectionHeader`, `getItemLayout` is `itemHeight`. Under React Native's name it's ignored; the
warning names the one to use (list.md has the whole table). TypeScript flags these too, as
props the component doesn't have; the warning is for JavaScript and spread props.

### SN_PRESSED_READ_ONCE

A `Pressable`'s function child read `pressed` while it ran, most likely by destructuring it,
`({ pressed }) => <Text>{pressed ? "Pressed" : "Press me"}</Text>`, as React Native writes it.
The child is called once, with a reactive state: what it read then doesn't change. Take the
state and read `state.pressed` where it's shown: `(state) => <Text>{state.pressed ? "Pressed" :
"Press me"}</Text>`. A `style` function is different: it's called again on each change, so
`style={({ pressed }) => …}` works.

### SN_SMALL_TOUCH_TARGET

Advisory. A `Pressable`'s touch area, its size plus its `hitSlop`, is under the platform's
minimum: 48 dp on Android (Material), 44 pt on iOS (Apple). It's hard to hit, and harder for
people with motor impairments. Add padding, a `minWidth`/`minHeight`, or a `hitSlop`. Checked
when it's pressed, from the size it measures then.

## Not checked

**Props a native view doesn't have.** Fabric drops a prop no view reads, so a typo in one does
nothing, as with style keys. On Android each view's native config is there
(`RN$LegacyInterop_UIManager_getConstantsForViewManager`, third-party views included), but it
isn't the whole list under Fabric: C++ parses some props itself. Measured on the emulator,
`RCTText`'s config lacks `color`, `fontWeight`, `lineHeight` and `text`, which Fabric's text
props take. A check against it would warn about correct code. TypeScript catches most of these
for Solid Native's components.

## iOS

Nothing here depends on Android. Item 7 needs the view's config on iOS too: RN reads it from
the view manager there as well (`getNativeComponentAttributes`), but that's unchecked. Item 10's
minimum is 44 pt on iOS, 48 dp on Android.
