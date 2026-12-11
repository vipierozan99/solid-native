# Diagnostics

In dev builds, Solid 2 reports common reactivity mistakes as diagnostics: a code
(`STRICT_READ_UNTRACKED`), a message, the component path, and a link to its docs. Solid Native
adds its own, for mistakes that only show up on the native side: a color native can't read, a
list that doesn't virtualize. Both go to the Console (logcat, RN DevTools) and to
`OBSERVE.diagnostics` (from `solid-js`), which tests and tools can read. Release builds have none
of this.

## Reading one

```
[SN_NO_SAFE_AREA_PROVIDER] Safe-area insets read outside a SafeAreaProvider: they're the window's at launch and won't update. Put a SafeAreaProvider at the root.
  in <App> › <Header>
  at src/Header.tsx:12:5
[SN_NO_SAFE_AREA_PROVIDER] what it means and how to fix it: https://vipierozan99.github.io/solid-native/guide/diagnostics/#sn_no_safe_area_provider
```

The component path (outermost first) and the innermost component's location come from dev
builds compiling each component call with its tag and location (the Babel preset, and the Vitest
plugin). A warning raised while writing a native prop ends with the view and prop:
`in <Card> › <View> › RCTView.style`. Each warning prints once per code and value.

**Where they show:** logcat (`adb logcat -s ReactNativeJS`) and RN DevTools' Console, not Metro's
terminal. Advisory codes print with `console.info`, so a Console filtered to warnings hides them.
Nothing is drawn on the device: the overlay is for errors.

**In tests**, `solidNative({ diagnostics: "fail" })` in the Vitest plugin fails a test that raises
a warning it didn't allow with `allowDiagnostics(code)` (testing.md). New apps run that way. By
hand:

```ts
import { OBSERVE } from "solid-js";
const capture = OBSERVE!.diagnostics.capture();
render(() => <Screen />);
expect(capture.stop()).toEqual([]);
```

A package reports one with `devWarn(code, message, options)` from the renderer.

## Codes

Solid's own codes are at
[docs.solidjs.com](https://docs.solidjs.com/reference/solid-js/diagnostics/). These are Solid
Native's.

### SN_NO_OWNER

A UI value or a gesture's handler was made with no owner (after an `await`, in an event handler
or a timer), so nothing disposes it until the app exits. Make it while the component is created,
or inside a root. A module's top level is fine.

### SN_NO_GESTURE_ROOT

A gesture or `<Text onPress>` rendered with no gesture root view around it: on Android nothing
recognizes. Every surface gets one when `@vipierozan99/solid-native-gestures` is installed; a
window of your own needs a `GestureHandlerRootView`.

### SN_NO_SAFE_AREA_PROVIDER

Safe-area insets read with no `SafeAreaProvider` above: they're the launch insets and don't
follow rotation. Put a `SafeAreaProvider` at the root.

### SN_NO_KEYBOARD_PROVIDER

`keyboardHeight()` or `keyboardProgress()` read with no `KeyboardProvider` mounted: they stay 0.
Put one at the root.

### SN_UNKNOWN_GESTURE_OPTION

A gesture got an option its kind doesn't have (a typo, or another kind's). It's ignored.

### SN_UNMATCHED_LINK

A deep link reached a `<Stack>` or `<Tabs>` whose `linking.screens` has no matching path.

### SN_INVALID_SVG_PROP

An unreadable SVG prop: a reference that isn't `url(#id)`, a length that isn't a number or
percentage, a `<Use href>` that isn't `#id`, a bad gradient stop. Also an unsupported `SvgXml`
filter primitive, which is left out.

### SN_INVALID_CANVAS_CHILD

Something that isn't a Skia element (text, a view) inside a `<Canvas>`. It's skipped.

### SN_NO_NATIVE_VIEW

`requireNativeView` (Expo) found no view by that name: the module isn't linked, or the name is
wrong.

### SN_STYLE_PROCESSOR_REPLACED

Two libraries called `setStyleProcessor` for the same style key; the last wins.

### SN_INVALID_COLOR

A color that native can't read (`"blu"`, a CSS form RN doesn't take, a missing `PlatformColor`):
it's treated as unset. Valid forms are `@react-native/normalize-colors`': names, `#rgb[a]`,
`#rrggbb[aa]`, `rgb[a]()`, `hsl[a]()`, `hwb()`, integers.

### SN_HANDLER_NOT_FUNCTION

An event prop got something other than a function, usually a call's result:
`onPress={save()}` runs `save` while rendering. Pass `onPress={save}` or
`onPress={() => save(id)}`. `null`, `undefined` and `false` mean "no handler".

### SN_UNKNOWN_STYLE_KEY

A style key React Native doesn't have: a typo (`backgroundColour`), CSS spelling
(`margin-top`), or web-only (`transition`). Native drops it; the warning suggests the likely key.

### SN_STYLE_FUNCTION

A style value is a function that isn't a UI value, most likely an unread signal:
`opacity: opacity` for `opacity: opacity()`. Only UI values from
`@vipierozan99/solid-native-animated` may be functions.

### SN_PROP_EVERY_FRAME

Advisory. A style key changed from JS every frame for about a second: an animation driven by a
signal, or a style following a JS `onScroll`. Each step waits on JS and a commit, so it drops
frames when JS is busy. Run it on the UI thread with `createUIMemo`, `withTiming`/`withSpring` or
an `onScrollUI` worklet (docs/animated.md). Short JS animations are fine, so it's only a note.

### SN_LIST_NOT_VIRTUALIZED

A `List` (or `SectionList`) laid out taller than one and a half screens along its axis: it had no
size, grew to hold every row, and renders all of them. Usually it's inside a `ScrollView` that
scrolls the same way, or in a content-sized parent. Give it a size (`flex: 1` in a sized parent)
and move what scrolled around it into `header` and `footer`.

### SN_IMAGE_NO_SIZE

An `Image` from a URI laid out with no width or height, so it doesn't show: RN doesn't size a
view by a file it hasn't loaded. Give it a width and height (or width and `aspectRatio`) in
`style`, or in its source. Bundled images (`require("./a.png")`) are sized by the file.

### SN_TEXT_INPUT_VALUE

A `TextInput` got a `value` prop, which it ignores: native owns the text (docs/textinput.md,
"No `value`, and JS writes as an explicit effect"). In place of `value={v} onChangeText={setV}`:

- `defaultValue` for the starting text;
- `onChangeText` to follow what's typed;
- `onChangeUI` to refuse or rewrite a keystroke before it's drawn (`mask`, `filter`, `maxLength`);
- the ref's `setText(text)` or `clear()` to change it from JS, in an effect if it follows a signal.

### SN_SCROLL_VIEW_CHILD_LAYOUT

`alignItems` or `justifyContent` in a `ScrollView`'s `style`. Those lay out the scroll view's
content view, not your children (`alignItems: "center"` shrinks it to its content). Put them in
`contentContainerStyle`. React Native throws here.

### SN_RN_PROP_NAME

A `List` or `SectionList` got a FlatList/FlashList/SectionList prop name: `keyExtractor` is
`key`, `ListHeaderComponent` is `header`, `ListEmptyComponent` is `empty`,
`ItemSeparatorComponent` is `separator`, `renderSectionHeader` is `sectionHeader`,
`getItemLayout` is `itemHeight` (list.md has the table). It's ignored. TypeScript flags these
too; the warning is for JavaScript and spread props.

### SN_PRESSED_READ_ONCE

A `Pressable`'s function child destructured `pressed`, as RN code does:
`({ pressed }) => <Text>{pressed ? "Pressed" : "Press me"}</Text>`. The child runs once, so that
value never changes. Read it where it's shown:
`(state) => <Text>{state.pressed ? "Pressed" : "Press me"}</Text>`. A `style` function is called
again on each change, so `style={({ pressed }) => …}` works.

### SN_SMALL_TOUCH_TARGET

Advisory. A `Pressable`'s size plus `hitSlop` is under the platform minimum (48 dp on Android,
44 pt on iOS), measured when it's pressed. Add padding, `minWidth`/`minHeight`, or `hitSlop`.

## Not checked

**Props a native view doesn't have.** Fabric drops a prop no view reads, so a typo in one does
nothing. Android's view configs can't be used to check: C++ parses some props itself, so the
configs miss correct ones (`RCTText`'s lacks `color` and `fontWeight`). TypeScript catches most
of these for Solid Native's components.

## iOS

Nothing here depends on Android. `SN_SMALL_TOUCH_TARGET`'s minimum is 44 pt on iOS.
