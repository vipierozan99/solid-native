# The component kit

What `@vipierozan99/solid-native-core` has beyond `View`, `Text`, `Pressable`, `ScrollView`, `TextInput`,
`List` and `SectionList` (docs/list.md): RN's everyday components, over the native views RN already ships, so they need no
native code of their own. Each takes RN's props and behaves as RN's does, with the differences
below. The playground's "Component kit" screen (`--es screen kit`) shows all of them.

Events have RN's types and payloads: `LayoutChangeEvent` (`onLayout`), `ScrollEvent`
(`nativeEvent` is RN's `NativeScrollEvent`), `TextInputChangeEvent`, `TextInputSubmitEditingEvent`
and the rest of TextInput's, `GestureResponderEvent` (touches, presses), all from core. Their
`target` and `currentTarget` are host nodes, not components.

| Component | Native view (Android / iOS) | Notes |
| --- | --- | --- |
| `Switch` | `AndroidSwitch` / `Switch` | Controlled: a toggle the app doesn't take flips back. A gesture that keeps its drag from a scroll or swipe around it. |
| `ActivityIndicator` | `AndroidProgressBar` / `ActivityIndicatorView` | `size`: `small` (20), `large` (36) or a number. |
| `Image` | `RCTImageView` | `source` as in RN (`require`, `{ uri, headers }`, several sizes), or `src`. RN's statics: `Image.getSize`, `getSizeWithHeaders`, `prefetch`, `abortPrefetch`, `queryCache`, `resolveAssetSource` (Android). |
| `ImageBackground` | `RCTView` around an `Image` | As RN's: `style` on the view, the rest on the image, `imageStyle`, `imageRef`. |
| `StatusBar` | `StatusBarManager` module | Renders nothing; a stack of mounted bars, last one wins. |
| `Modal` | `RCTModalHostView` | Content in a window of its own, with its own gesture root; Back calls `onRequestClose`. Only that: Back goes to the modal's window, not to `BackHandler`, so a `Stack` inside doesn't pop by itself (as in RN). Pop it there: `onRequestClose={() => (nav.canGoBack() ? nav.pop() : close())}`, or use a stack screen with `presentation: "modal"` (navigation.md). |
| `SafeAreaView` | `RNCSafeAreaView` (react-native-safe-area-context) | Pads (or with `mode="margin"`, margins) by the system bars and cutouts it overlaps, natively; `edges` picks which. Needs no provider. |
| `SafeAreaProvider` | `RNCSafeAreaProvider` (react-native-safe-area-context) | Reports its insets: `safeAreaInsets()` and `safeAreaFrame()` read the nearest one as signals (docs/styling.md, "Safe areas"). |
| `KeyboardAvoidingView` | `RCTView` | `padding`, `height` or `position` by what the keyboard covers. Below @vipierozan99/solid-native-animated's `KeyboardProvider`, it moves with the keyboard frame by frame (docs/animated.md, "Keyboard"). |
| `RefreshControl` | `AndroidSwipeRefreshLayout` / `PullToRefreshView` | For `ScrollView`'s `refreshControl`. |
| `Button` | `Pressable` over `RCTView` and `Text` | Android's look: an uppercase title on `color`, gray when `disabled`. Uppercase by `textTransform`, so `getByText` and screen readers get the title as written (RN uppercases the string). Dims while pressed where RN's ripples. |
| `Keyboard` | keyboard events | `addListener`, `dismiss`, `isVisible`, `metrics`. A `ScrollView`'s `keyboardShouldPersistTaps` decides what a tap does while it's up (docs/gestures.md, "Keyboard taps"). |

## Controlled values

`Switch` and `RefreshControl` are controlled the way RN's are. Native changes first: the switch
flips, or the spinner shows when pulled. The handler runs and its writes are applied. Then, if
`value` or `refreshing` didn't follow, native is set back. So an app that ignores a toggle shows
no change, with no React-style re-render to compare against:

```tsx
const [on, setOn] = createSignal(false);
<Switch value={on()} onValueChange={setOn} />

const [refreshing, setRefreshing] = createSignal(false);
<ScrollView refreshControl={<RefreshControl refreshing={refreshing()} onRefresh={load} />}>
```

## Props read once

Most props follow their signals: `style={{ opacity: visible() ? 1 : 0 }}` updates the view. A
few are read once, when the component is made, because they decide what's created (another
native view, a list's layout) or start something that runs on its own:

| Component | Read once | Why |
|---|---|---|
| `ScrollView` | `horizontal`, `refreshControl`, `gesture` | `horizontal` is another native view on Android; the refresh control wraps the scroll view. |
| `List` | `horizontal`, `numColumns`, `inverted`, whether `itemType` and `stickyHeaderIndices` are given, whether `onViewableItemsChanged` is | They make the list's layout. |
| `SectionList` | `stickySectionHeaders`, whether `sectionHeader` is given | As `List`'s. |
| `TextInput` | `defaultValue`, `multiline`, `onChangeUI`, `autoFocus` | Native owns the text (`setText` changes it); the controller is installed on the UI thread. |
| `Pressable` | its function child (called once, with a reactive state) | Read `state.pressed` where it's shown (`SN_PRESSED_READ_ONCE`). |
| `BottomSheet` | `index` (the one it starts at), `enablePanDownToClose` | `snapToIndex` moves it after. |
| `Stack`, `Tabs`, `Drawer` | `screens`, `initial`; `Drawer`'s `drawerType`, `drawerPosition`, `overlayOpacity` | docs/navigation.md. |

To change one, make the component again: `<Show when={horizontal()} keyed>{(h) => <ScrollView
horizontal={h}>…</ScrollView>}</Show>`. A `ref` is read once too, as in any Solid component.

## Differences from RN

Touch is different throughout: `Pressable`, `ScrollView`, `Switch`, `<Text onPress>` and
`Modal` are react-native-gesture-handler gestures, and there's no JS responder. docs/gestures.md,
"Compared with React Native, RNGH and Reanimated", has what that changes.

- **`StatusBar`, with nothing mounted, follows the color scheme.** RN goes back to `default`,
  which on Android means light icons: on a light app they vanish once the last `<StatusBar>`
  unmounts. Here the base is `auto` (dark icons in light mode) until `StatusBar.setBarStyle`
  sets one. There's no `backgroundColor` or `translucent`, as in RN 0.76+: Android apps draw
  edge to edge, so pad with `SafeAreaView` or `StatusBar.currentHeight`.
- **`KeyboardAvoidingView` measures itself in the window.** RN compares its parent-relative
  `y` to the keyboard's screen position, which is right only when the view's parent is at the
  top of the screen. Without animated's `KeyboardProvider` it jumps once the keyboard has moved;
  RN uses `LayoutAnimation` with the keyboard's timing.
- **`Keyboard` is our own module.** RN's pulls in the React renderer (through
  `dismissKeyboard` and `TextInputState`). `dismiss` blurs the focused `TextInput`.
- **`Modal` unmounts its content while hidden**, as RN's does on Android. `transparent` gives
  the content no background; `backdropColor` sets one.
- **A form in a `Modal`: put a `KeyboardAvoidingView` around it.** On Android the keyboard
  covers a Modal's content, inputs included: the dialog's window doesn't resize for it, as with
  RN (and with `statusBarTranslucent`, it can't). `<KeyboardAvoidingView behavior="padding">` as
  the Modal's root moves a bottom sheet above the keyboard; `keyboardHeight()` from
  @vipierozan99/solid-native-animated does it on the UI thread for a custom layout. `autoFocus`
  and `focus()` in `onShow` bring the keyboard up there (docs/textinput.md).
- **`RefreshControl` on Android wraps the scroll view**, as RN's does: layout styles (margin,
  flex, size, position) go on the refresh layout, the rest on the scroll view.

## Not here

`TouchableOpacity`-style wrappers: use `Pressable` (not planned, docs/parity.md). The imperative
APIs (`Alert`, `Linking`, `Share`, `Vibration`, `Dimensions`, `Appearance`, `Clipboard`,
`AccessibilityInfo`, …), `StyleSheet`, `PlatformColor` and the environment signals
(`windowDimensions()`, `colorScheme()`) are in docs/styling.md.

## iOS

Not built. The iOS halves above (`PullToRefreshView`, `UISwitch` commands, `KeyboardObserver`)
are written from RN's code and have never run.
