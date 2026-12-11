# Feature parity with React Native + Expo

This page compares Solid Native with what an app gets from React Native 0.88, Expo SDK 58,
react-native-gesture-handler, Reanimated 4 and React Navigation (native stack, bottom tabs,
drawer). Each feature links to the doc that covers it in detail.

**Status:** **Same** (same behavior, usually the same names), **Different** (works, with a
different API on purpose), **Partial** (the main case works; gaps listed), **Unchecked** (never run
on a device), **Missing**, **Ahead** (does something the RN stack doesn't). **Effort:** S is a day
or less, M a few days, L a week or more.

Everything is checked on the Android emulator (debug and release) unless a row says otherwise.
**iOS has never been built:** read "Same" as "Same on Android".

## Summary

| Area | Where it stands |
|---|---|
| Platform | Android only. iOS is the biggest and riskiest gap. |
| Rendering | Fabric, through our own renderer. Even with React or faster (benchmark.md). |
| Core components | The common ones exist. |
| Imperative APIs | RN's own (`Alert`, `Linking`, `AppState`, …) from core. Window size, color scheme and font scale are signals. |
| Styling | RN's keys, types and CSS-like strings, `StyleSheet`, `PlatformColor`. |
| Touch and gestures | One gesture system (RNGH) for everything. Pressable has no ripple or hover. |
| Animation | Reanimated's model and names on a Solid API, transitions included. |
| Text input | Native-owned text, decided by a controller on the UI thread. No `value` prop. |
| Lists | A recycling `List` with FlatList's layouts, using less CPU than FlatList. |
| Navigation | Native stack, native bottom tabs, a drawer, deep links. No file-based routing. |
| Native modules and Expo | Expo's tooling and imperative modules work; native views through `nativeComponent` and `requireNativeView`. React wrappers can't be used. |
| Dev tools | Fast refresh, error overlay, DevTools' JS tabs and an Elements tab. No Solid component tree. |
| Testing | Unit tests for apps (Vitest + a Testing Library API). |
| Shipping | 0.0.1 on npm. Store builds, OTA updates, EAS and physical devices untried. |

## Platform and runtime

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Android, new architecture (Fabric, TurboModules, Hermes) | Same | The only target. | |
| iOS | Missing | The renderer's C++ module, the UI-thread graph, transitions, TextInput relayout and the keyboard observer are written for Android. | L |
| Web, Windows, macOS, TV | Missing | Not planned. | |
| Old architecture (Paper) | Missing | Not planned: Fabric only (architecture.md). | |
| Physical device | Unchecked | Emulator only. | S |

## Rendering

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Host tree, commits | Different | Solid's universal renderer over RN's binding, one `completeRoot` per task (architecture.md §4). | |
| Update cost | Ahead | A prop 50 levels down takes half React's time; row updates even or better. 1k-row create and clear: 174 vs 167 ms, 18 vs 14.5 ms (benchmark.md, "Compared with React"). | |
| Error boundaries, Suspense, transitions | Different | Solid 2's `<Errored>`, `<Loading>` and async primitives. | |
| Multiple surfaces (`AppRegistry`) | Partial | `registerApp(name, App)`; modal hosts work. Headless JS untried. | S |
| Concurrent rendering, `startTransition` | Different | Not applicable: Solid has no render phase to interrupt. | |

## Components

docs/components.md has the details.

| RN | Status | Notes | Effort |
|---|---|---|---|
| `View`, `Text`, nested text | Same | Nested `<Text>` is a virtual span. `onTextLayout` gives the lines. | |
| `ScrollView` | Same | With `keyboardShouldPersistTaps`, `keyboardDismissMode` (gestures.md). Its ref has `scrollTo`, `scrollToEnd`, `flashScrollIndicators`; every view's has `measure*`. | |
| `Image` | Same | Sources, resize modes, events, and RN's statics (`getSize`, `prefetch`, `queryCache`, …) through Android's image loader; iOS's loader isn't built. | |
| `ImageBackground` | Same | RN's, with `imageStyle` and `imageRef`. | |
| `TextInput` | Different | See "Text input" below. | |
| `Pressable` | Partial | Press, long press, in/out, `hitSlop`, focus, keyboard press. No `android_ripple`, no hover. | M |
| `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback`, `TouchableNativeFeedback` | Missing | Use `Pressable` with a style function (RN's docs point there too). | |
| `Button` | Same | Android's look, on `Pressable`; dims while pressed instead of rippling. | |
| `Switch` | Same | | |
| `ActivityIndicator` | Same | | |
| `Modal` | Same | | |
| `SafeAreaView` | Same | react-native-safe-area-context's, with `edges` and `mode`. `SafeAreaProvider`; insets and frame as signals (`safeAreaInsets()`, `useSafeAreaInsets`). No `SafeAreaListener`, `withSafeAreaInsets`. | |
| `StatusBar` | Same | | |
| `KeyboardAvoidingView` | Same | Under `KeyboardProvider` (animated, on react-native-keyboard-controller) it follows the keyboard frame by frame, which RN's doesn't on Android. `keyboardHeight()`, `keyboardProgress()` as UI values. No interactive dismiss on Android. | |
| `RefreshControl` | Same | iOS half written, not run. | |
| `FlatList`, `VirtualizedList` | Different | Use `List` (see "Lists"). | |
| `SectionList` | Same | On `List`, with row types (list.md). | |
| `DrawerLayoutAndroid` | Missing | Use navigation's `Drawer`. | S |
| `InputAccessoryView` | Missing | iOS only. | S |
| Third-party native views | Different | `nativeComponent(name, …)` for a Fabric component, `requireNativeView` for an Expo module's. The React wrapper's JS logic has to be redone (dx.md, "Native views from libraries"). | per library |

## Imperative APIs

docs/styling.md has the details. Core exports RN's own modules, loaded on first use. The
React-free `react-native` shim (`packages/metro-config/react-native-without-react.js`) also serves
`import { Alert } from "react-native"`, in apps and libraries.

| RN | Status | Notes | Effort |
|---|---|---|---|
| `Platform`, `PixelRatio`, `NativeModules`, `TurboModuleRegistry`, event emitters | Same | | |
| `Keyboard` | Same | Core's own, reactive. | |
| `BackHandler` | Same | | |
| `Dimensions`, `useWindowDimensions` | Same | Plus `windowDimensions()`, `screenDimensions()`, `fontScale()` as signals. | |
| `Appearance`, `useColorScheme` | Same | Plus `colorScheme()` as a signal. | |
| `Alert`, `Linking`, `Share`, `Vibration`, `ToastAndroid`, `PermissionsAndroid`, `AppState`, `I18nManager` | Same | `Vibration` and `Linking.canOpenURL` need the usual manifest entries. | |
| `AccessibilityInfo`, `Clipboard` | Same | Plus `screenReaderEnabled()`, `reduceMotionEnabled()` signals. `AccessibilityInfo` Android only. | |
| `Settings`, `ActionSheetIOS`, `LayoutAnimation`, `UIManager`, `findNodeHandle` | Missing | For `LayoutAnimation` use `layout` transitions; for `findNodeHandle`, a `ref`. | S each |
| `Animated`, `PanResponder`, `Easing` (RN's) | Different | Use `@vipierozan99/solid-native-animated` and `@vipierozan99/solid-native-gestures`. | |

## Styling and layout

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Style props, Yoga layout, transforms | Same | | |
| CSS-like values: `boxShadow`, `filter`, gradients, transform and `transformOrigin` strings, `aspectRatio: "16/9"` | Same | RN's converters. | |
| Typed styles | Same | RN's `ViewStyle`, `TextStyle`, `ImageStyle`; any value may be a UI value. | |
| Style arrays, falsy entries | Same | | |
| `StyleSheet.create`, `flatten`, `compose`, `hairlineWidth`, `absoluteFill` | Same | A sheet in the same file costs nothing per element (the Babel preset makes it static); an imported one costs an effect. | |
| `PlatformColor`, `DynamicColorIOS` | Same | `DynamicColorIOS` unbuilt (iOS). | |
| `accessible`, `accessibilityLabel`, `accessibilityRole`, … | Same | Not audited with TalkBack. | M |
| `aria-*`, `role`, `id`, `tabIndex` aliases | Same | Mapped as RN maps them, in the renderer (`aria.ts`). | |
| `testID`, `nativeID`, `onLayout`, `pointerEvents` | Same | | |

## Touch and gestures

docs/gestures.md has the details and an API comparison with RN and RNGH.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| One gesture system | Ahead | Built-ins (Pressable, Text presses, ScrollView, Switch) are RNGH gestures, so they can't fight RNGH gestures: there's no JS responder. | |
| RNGH gestures: tap, long press, pan, pinch, rotation, fling, hover, native, manual | Same | `create*Gesture`; `simultaneous`, `exclusive`, `competing`. | |
| Gesture callbacks on the UI thread | Same | `"worklet"` callbacks. | |
| `onStartShouldSetResponder` and the responder system | Different | None. `onTouch*` events only observe; move `PanResponder` code to gestures. | |
| `keyboardShouldPersistTaps` | Same | For built-ins; third-party native controls in `never` mode aren't covered. | M |
| Pressable `android_ripple` | Missing | Needs RN's `nativeBackgroundAndroid` on the view. | M |
| Pressable hover | Missing | Likely through RNGH's hover gesture. | M |
| Host scaling | Unchecked | The host's virtual-children list is sent whole on each change; measured to 200 pressables. | M |

## Animation

docs/animated.md and docs/transitions.md have the details.

| Reanimated | Status | Notes | Effort |
|---|---|---|---|
| Shared values, derived values, animated styles | Different | `createUIValue`, `createUIMemo`, a UI value in any `style`. No `Animated.*` components or hooks. | |
| `withTiming`, `withSpring`, `withDecay`, `withDelay`, `withSequence`, `withRepeat`, `Easing`, `interpolate`, `interpolateColor` | Same | Same names and main options. | |
| `runOnJS`, `useAnimatedReaction` | Different | `scheduleOnRN`, `toJS`. | |
| Reading a shared value synchronously from JS | Different | `readOnUI(x)`, a blocking read; `toJS` mirrors it to a signal (animated.md, "API"). | |
| `useAnimatedProps` | Different | Not needed: a UI value goes in any prop. | |
| `entering`, `exiting`, `layout`, `sharedTransitionTag`, `Keyframe` | Same | Same props and builders; limits in transitions.md, "Limitations". | |
| `useAnimatedKeyboard`, `useScrollViewOffset`, `useAnimatedRef`, `measure`, `scrollTo`, `dispatchCommand` | Different | `keyboardHeight()`, `keyboardProgress()`, `createScrollOffset(ref)`, `createUIRef()`; the rest take the ref in a worklet (animated.md, "Refs"). | |
| Swipe down to close the keyboard (`KeyboardGestureArea`) | Same | Android 11+ (animated.md, "Swipe to dismiss"). | |
| Cost | Same | Even with Reanimated up to 400 animated boxes; fewer dropped frames at 800 and 1,600 (benchmark.md, "Animations against Reanimated"). | |

## Text input

docs/textinput.md has the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Uncontrolled input, events, keyboard props | Same | | |
| Controlled `value` | Different | No `value` prop. A controller (`onChangeUI`) refuses or rewrites each change; JS writes with `setText` on the ref. | |
| Formatting and masks | Ahead | The raw keystroke is never drawn; `mask`, `filter`, `upperCase`, `maxLength` place the cursor and respect the composing word. | |
| `selection` prop | Different | `setSelection` on the ref (in an effect, if it follows state). | |
| Growing multiline | Ahead | No one-frame flicker. | |
| `onKeyPress` for hardware keys | Partial | Soft keyboard only on Android, as in RN. | |
| iOS | Missing | | |

## Lists

docs/list.md has the details.

| FlatList | Status | Notes | Effort |
|---|---|---|---|
| Virtualized vertical list, `onEndReached`, `scrollToIndex`, `scrollToOffset` | Same | `List` recycles slots and creates no views while scrolling: less JS and UI CPU than FlatList, a longer p99 tail on the main thread (benchmark.md, "Lists against FlatList"). | |
| `horizontal`, `numColumns` | Same | | |
| `ItemSeparatorComponent`, `ListHeaderComponent`, `ListFooterComponent`, `ListEmptyComponent` | Same | `separator`, `header`, `footer`, `empty`. | |
| `stickyHeaderIndices` | Same | Vertical, one column, not inverted. | |
| `inverted` (chat) | Same | | |
| `maintainVisibleContentPosition` | Same | Anchors on the first visible row's key. | |
| `viewabilityConfig`, `onViewableItemsChanged` | Same | No `viewabilityConfigCallbackPairs`. | |
| Row types (pools per kind) | Same | `itemType`, as FlashList's `getItemType`. | |

## Navigation

docs/navigation.md has the details.

| React Navigation / Expo Router | Status | Notes | Effort |
|---|---|---|---|
| Native stack: push, pop, replace, options, Back, swipe back, modals | Same | React Navigation's option names. | |
| Header buttons, custom header views, search bar | Same | `headerLeft`, `headerRight`, `headerTitle`, `headerSearchBarOptions` (navigation.md, "Header views"). | |
| Tabs (bottom, native) | Partial | `Tabs` on react-native-screens' native tabs: icons, badges, lazy tabs, reselect pops. No JS tab bar or top tabs. | M |
| Drawer | Same | On gestures and UI values (navigation.md, "Drawer"). The system back gesture takes the edge. | |
| Deep links, linking config | Partial | `linking` on `Stack`, `Tabs`, `Drawer`: prefixes, path patterns, `parse`, query strings, nesting, the launch URL. No custom `getStateFromPath`. | S |
| State persistence | Same | `initialState` and `onStateChange` on `NavigationContainer` (navigation.md, "Saving the state"). | |
| Freezing hidden screens | Partial | `freezeOnBlur`: nothing is committed for a hidden screen, but its effects still run (navigation.md, "Hidden screens"). | |
| File-based routing (Expo Router) | Missing | | L |
| Typed routes | Same | `Stack<Routes>`, `Drawer<Routes>`, `useNavigation<Routes>()`, `useDrawer<Routes>()`. | |

## Native modules and Expo

docs/dx.md, "Libraries" and "Expo", has the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| TurboModules and autolinking | Same | | |
| Libraries that import `react-native` for imperative APIs | Same | Through the shim; React APIs read as `undefined`. | |
| Bottom sheet | Partial | `@vipierozan99/solid-native-bottom-sheet` (bottom-sheet.md): snap points, fling, backdrop. No scrollable contents, dynamic sizing or modal sheets. | M |
| Libraries whose API is React components or hooks | Missing | Each needs a Solid wrapper (e.g. `react-native-mmkv`'s hooks; its imperative API works). | per library |
| `react-native-svg` | Same | `@vipierozan99/solid-native-svg` (svg.md). No `SvgCss`, `LocalSvg`, or element ref methods (`getBBox`, `toDataURL`). | |
| `@shopify/react-native-skia` | Same | `@vipierozan99/solid-native-skia` (skia.md). No `onSize`, offscreen helpers, or web. | |
| Expo CLI: `expo start`, `prebuild`, config plugins, `export:embed` | Same | | |
| Expo modules with an imperative API | Same | e.g. `expo-constants`, `expo-file-system`, `expo-keep-awake`. | |
| Expo modules' native views | Different | `requireNativeView` (e.g. `expo-image`, `expo-linear-gradient`). | |
| Expo modules' hooks | Missing | React hooks; Solid equivalents per module. | per module |
| `expo-router` | Missing | See "Navigation". | L |
| `expo-dev-client`, EAS Build, EAS Update | Unchecked | | M |

## Developer experience

docs/dx.md and docs/devtools.md have the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Metro, HMR, fast refresh | Same | Keeps state above the edited component. | |
| Error overlay (LogBox) | Partial | Compile and uncaught errors. Warnings go only to the Console (docs/diagnostics.md). | S |
| DevTools: Console, Sources, Network | Same | | |
| DevTools: Elements tab, element inspector | Ahead | A live native view tree with editable styles. | |
| Component tree and props (React DevTools) | Missing | devtools.md, "What doesn't". | L |
| Performance and Memory tabs | Unchecked | | S |
| New app (`create-expo-app`) | Partial | `pnpm create @vipierozan99/solid-native`; `--expo` for Expo's tooling (dx.md, "New app", "Expo"). | S |
| TypeScript | Same | | |

## Testing

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Unit tests with a fake native side (Jest + RN's preset) | Different | Vitest: `@vipierozan99/solid-native-testing/vitest` (testing.md, "Testing an app"). New apps have it. | |
| Testing Library (`render`, `screen`, `fireEvent`) | Same | RN Testing Library's API: queries (role, text, testID, label, …), `fireEvent` with its event names, `userEvent`, `waitFor`, `renderHook`, its matchers; hidden views excluded. `native` drives alerts, links, Back and tabs. | S |
| E2E (Maestro, Detox) | Partial | The repo's emulator tests (testing.md, L3) aren't packaged for apps. `testID` reaches the accessibility tree, so Maestro should work; not set up. | S |

## Shipping

| Feature | Status | Effort |
|---|---|---|
| Packages on npm (0.0.1, `@vipierozan99/solid-native-*`) | Same | |
| Release builds (Gradle, R8, Hermes bytecode) | Same | |
| Play Store and App Store builds, EAS Build | Unchecked | M |
| OTA updates (EAS Update, CodePush successors) | Unchecked | M |

## What to do next

In priority order.

1. **iOS** (L). The main risk: the binding, the scheduler, the UI graph and the transitions are
   Android only.
2. **Dogfooding** (S each). Build the next app on the npm packages; release 0.0.2 with
   `pnpm release`. Open (TODO.md): a dropped tap after a List re-binds rows, not reproduced.
3. **Navigation** (L). A file-based layer. Android predictive back can't scrub shared transitions
   across screens until react-native-screens supports it (transitions.md, "Shared transitions").
4. **Lists**: run the list benchmark again.
5. **Ecosystem wrappers** (per library). The bottom sheet's scrollable contents.
6. **Testing** (S). The CI emulator job (testing.md, "Not built yet").
7. **Pressable feedback** (M). `android_ripple` and hover.
8. **DevTools' Solid tree** (L). devtools.md, "What doesn't".
9. **Shipping** (M). A physical device, a store build, OTA updates, the dev client.

Accessibility is checked through the accessibility tree (uiautomator's dump), not with TalkBack.
