# The component kit

What `@vipierozan99/solid-native-core` has beyond `View`, `Text`, `Pressable`, `ScrollView`, `TextInput`,
`List` and `SectionList` (docs/list.md): RN's everyday components, over the native views RN
already ships. Each takes RN's props and behaves as RN's does, with the differences below. The
playground's "Component kit" screen (`--es screen kit`) shows all of them.

Events have RN's types and payloads (`LayoutChangeEvent`, `ScrollEvent`, `TextInputChangeEvent`,
`GestureResponderEvent`, …, exported from core). Their `target` and `currentTarget` are host
nodes, not components.

| Component | Native view (Android / iOS) | Notes |
| --- | --- | --- |
| `Switch` | `AndroidSwitch` / `Switch` | Controlled: a toggle the app doesn't take flips back. Its drag wins over a scroll or swipe around it. |
| `ActivityIndicator` | `AndroidProgressBar` / `ActivityIndicatorView` | `size`: `small` (20), `large` (36) or a number. |
| `Image` | `RCTImageView` | `source` as in RN (`require`, `{ uri, headers }`, several sizes), or `src`. RN's statics (`getSize`, `prefetch`, `queryCache`, …), Android only. A URI image needs a size (`SN_IMAGE_NO_SIZE`). |
| `ImageBackground` | `RCTView` around an `Image` | As RN's: `style` on the view, the rest on the image, `imageStyle`, `imageRef`. |
| `StatusBar` | `StatusBarManager` module | Renders nothing; a stack of mounted bars, last one wins. |
| `Modal` | `RCTModalHostView` | A window of its own, with its own gesture root. Back calls `onRequestClose` only, not `BackHandler`, so a `Stack` inside doesn't pop (as in RN): `onRequestClose={() => (nav.canGoBack() ? nav.pop() : close())}`, or use a stack screen with `presentation: "modal"` (navigation.md). |
| `SafeAreaView` | `RNCSafeAreaView` (react-native-safe-area-context) | Pads (or with `mode="margin"`, margins) by the system bars and cutouts it overlaps, natively; `edges` picks which. Needs no provider. |
| `SafeAreaProvider` | `RNCSafeAreaProvider` (react-native-safe-area-context) | Reports its insets: `safeAreaInsets()` and `safeAreaFrame()` read the nearest one as signals (docs/styling.md, "Safe areas"). |
| `KeyboardAvoidingView` | `RCTView` | `padding`, `height` or `position` by what the keyboard covers. Below @vipierozan99/solid-native-animated's `KeyboardProvider`, it moves with the keyboard frame by frame (docs/animated.md, "Keyboard"). |
| `RefreshControl` | `AndroidSwipeRefreshLayout` / `PullToRefreshView` | For `ScrollView`'s `refreshControl`. |
| `Button` | `Pressable` over `RCTView` and `Text` | Android's look, gray when `disabled`. Uppercase by `textTransform`, so `getByText` and screen readers get the title as written. Dims while pressed instead of rippling. |
| `Keyboard` | keyboard events | `addListener`, `dismiss`, `isVisible`, `metrics`. A `ScrollView`'s `keyboardShouldPersistTaps` decides what a tap does while it's up (docs/gestures.md, "Keyboard taps"). |

## Controlled values

`Switch` and `RefreshControl` are controlled as in RN: native changes first, the handler runs,
and if `value` or `refreshing` didn't follow, native is set back. An app that ignores a toggle
shows no change:

```tsx
const [on, setOn] = createSignal(false);
<Switch value={on()} onValueChange={setOn} />

const [refreshing, setRefreshing] = createSignal(false);
<ScrollView refreshControl={<RefreshControl refreshing={refreshing()} onRefresh={load} />}>
```

## Props read once

Most props follow their signals. A few are read once, when the component is made, because they
decide what's created (another native view, a list's layout) or start something that runs on its
own. Changing them later does nothing:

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

Touch is different throughout: `Pressable`, `ScrollView`, `Switch`, `<Text onPress>` and `Modal`
are react-native-gesture-handler gestures, and there's no JS responder (docs/gestures.md).

- **`StatusBar`, with nothing mounted, follows the color scheme** (`auto`) until
  `StatusBar.setBarStyle` sets one; RN's falls back to light icons, which vanish on a light app.
  No `backgroundColor` or `translucent`, as in RN 0.76+: apps draw edge to edge, so pad with
  `SafeAreaView` or `StatusBar.currentHeight`.
- **`KeyboardAvoidingView` measures itself in the window,** so it's right wherever its parent
  is (RN's assumes the parent is at the top of the screen). Without animated's
  `KeyboardProvider` it jumps once the keyboard has moved.
- **`Keyboard` is core's own** (RN's pulls in React). `dismiss` blurs the focused `TextInput`.
- **`Modal` unmounts its content while hidden**, as RN's does on Android. `transparent` gives
  the content no background; `backdropColor` sets one.
- **A form in a `Modal` needs a `KeyboardAvoidingView` around it.** On Android the keyboard
  covers a Modal's content: its window doesn't resize, as in RN. Make
  `<KeyboardAvoidingView behavior="padding">` the Modal's root, or use `keyboardHeight()` from
  animated for a custom layout. `autoFocus`, or `focus()` in `onShow`, brings the keyboard up.
- **`RefreshControl` on Android wraps the scroll view**, as in RN: layout styles (margin, flex,
  size, position) go on the refresh layout, the rest on the scroll view.

## Not here

`TouchableOpacity`-style wrappers: use `Pressable` (not planned, docs/parity.md). The imperative
APIs (`Alert`, `Linking`, `Share`, `Vibration`, `Dimensions`, `Appearance`, `Clipboard`,
`AccessibilityInfo`, …), `StyleSheet`, `PlatformColor` and the environment signals
(`windowDimensions()`, `colorScheme()`) are in docs/styling.md.

## iOS

Not built. The iOS halves above (`PullToRefreshView`, `UISwitch` commands, `KeyboardObserver`)
are written from RN's code and have never run.
