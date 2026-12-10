# Feature parity with React Native + Expo

This page compares Solid Native with what an app gets from React Native 0.88, Expo SDK 58,
react-native-gesture-handler, Reanimated 4 and React Navigation (native stack, bottom tabs,
drawer). It is current as of December 2026, on `main`. Each feature links to the doc that
covers it in detail.

**Status words:**
- **Same**: same behavior, and usually the same names.
- **Different**: works, but with a different API or model, on purpose.
- **Partial**: the main case works; the rest of what RN does is listed.
- **Unchecked**: reachable, but never run on a device.
- **Missing**: not there.
- **Ahead**: does something the RN stack doesn't.

**Effort:** S is a day or less. M is a few days. L is a week or more.

Unless a row says otherwise, everything was built and checked on the Android emulator (x86_64,
debug and release). **iOS has never been built.** Read every "Same" below as "Same on Android".

## Summary

| Area | Where it stands |
|---|---|
| Platform | Android only. iOS is the biggest gap and the riskiest one. |
| Rendering | Fabric, through our own renderer. Even with React or faster (benchmark.md). |
| Core components | The common ones exist, ImageBackground included. |
| Imperative APIs | RN's own (`Alert`, `Linking`, `Share`, `AppState`, …) from core, checked on device. The environment (`windowDimensions()`, `colorScheme()`, `fontScale()`) is signals. |
| Styling | RN's keys, types and CSS-like strings (shadows, filters, gradients), `StyleSheet`, `PlatformColor`. |
| Touch and gestures | One gesture system (RNGH) for everything, by design. Pressable has focus but no ripple or hover. |
| Animation | Reanimated's model and names on a Solid API. Transitions, refs in worklets (`measure`, `scrollTo`) and UI values in any prop included. |
| Text input | Native-owned text, decided by a controller on the UI thread. Ahead of RN for masks. No `value` prop. |
| Lists | A recycling `List` that uses less CPU than FlatList, with FlatList's layouts (horizontal, columns, inverted, sticky rows, sections). |
| Navigation | A native stack (with header views and a search bar), native bottom tabs and a drawer, with deep links. No file-based routing. |
| Native modules and Expo | Expo's tooling and imperative modules work. Native views go through `nativeComponent` and `requireNativeView`. React wrappers can't be used; SVG has a Solid one. |
| Dev tools | Fast refresh, error overlay, DevTools' JS tabs and an Elements tab. No Solid component tree. |
| Testing | Apps get unit tests (`@vipierozan99/solid-native-testing`: a Vitest plugin and a Testing Library API). The repo also runs emulator scenario tests. |
| Shipping | 0.0.1 on npm. Store builds, OTA updates, EAS, dev client and a physical device are untried. |

## Platform and runtime

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Android, new architecture (Fabric, TurboModules, Hermes) | Same | The only architecture we target. | |
| iOS | Missing | Not built. The renderer's C++ module (commit scheduling, mount pipeline), the UI-thread graph, transitions, TextInput relayout and keyboard observer are all written for Android or from RN's code. | L |
| Web, Windows, macOS, TV | Missing | Not planned. | |
| Old architecture (Paper) | Missing | Not planned. Fabric-only by design (architecture.md). | |
| Physical device | Unchecked | Emulator only so far. | S |

## Rendering

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Host tree, commits | Different | Solid's universal renderer over RN's own binding, one `completeRoot` per task (architecture.md §4). | |
| Update cost | Ahead | A prop 50 levels down takes half React's time. Row updates are even or favor Solid. 1k-row create and clear are close to React's: 174 against 167 ms, 18 against 14.5 (benchmark.md, "Compared with React"). | |
| Error boundaries, Suspense, transitions | Different | Solid 2's `<Errored>`, `<Loading>` and async primitives replace React's. | |
| Multiple surfaces (`AppRegistry`) | Partial | `registerApp(name, App)`. Modal hosts work. Headless JS tasks are untried. | S |
| Concurrent rendering, `startTransition` | Different | Not applicable. Solid has no render phase to interrupt. | |

## Components

docs/components.md has the details.

| RN | Status | Notes | Effort |
|---|---|---|---|
| `View`, `Text`, nested text | Same | Nested `<Text>` becomes a virtual span, as in RN. | |
| `ScrollView` | Same | With `keyboardShouldPersistTaps` and `keyboardDismissMode` (gestures.md). Its `ref` (`ScrollViewNode`) has `scrollTo({ x, y, animated })`, `scrollToEnd`, `flashScrollIndicators`; any view's has `measure`, `measureInWindow`, `measureLayout`. | |
| `Image` | Same | Sources, resize modes, events. RN's statics on `Image`: `getSize`, `getSizeWithHeaders`, `prefetch`, `abortPrefetch`, `queryCache`, `resolveAssetSource` (Android's image loader; iOS has its own module, `NativeImageLoaderIOS`, whose `getSize` resolves to `[width, height]`: not built). | |
| `ImageBackground` | Same | RN's: `style` on the view, the rest on the image, `imageStyle`, `imageRef`. | |
| `TextInput` | Different | See "Text input" below. | |
| `Pressable` | Partial | Press, long press, in and out, `hitSlop`, focus, blur, keyboard press. No `android_ripple`, no hover (`onHoverIn`/`Out`). | M |
| `TouchableOpacity`, `TouchableHighlight`, `TouchableWithoutFeedback`, `TouchableNativeFeedback` | Not planned | RN's docs point new code to `Pressable`, which covers them with a style function. |
| `Button` | Same | Android's look, on `Pressable`; dims while pressed where RN's ripples. | — |
| `Switch` | Same | | |
| `ActivityIndicator` | Same | | |
| `Modal` | Same | | |
| `SafeAreaView` | Same | react-native-safe-area-context's, with `edges` and `mode` (RN deprecated its own). `SafeAreaProvider`, and the insets and frame as signals (`safeAreaInsets()`, `useSafeAreaInsets` for ports). No `SafeAreaListener`, `withSafeAreaInsets`. | |
| `StatusBar` | Same | | |
| `KeyboardAvoidingView` | Same | Below `KeyboardProvider` (@vipierozan99/solid-native-animated, on react-native-keyboard-controller), it follows the keyboard frame by frame, which RN's doesn't on Android (checked on the emulator). `keyboardHeight()` and `keyboardProgress()` as UI values. No interactive dismiss on Android yet. | |
| `RefreshControl` | Same | Android checked. iOS half written, not run. | |
| `FlatList`, `VirtualizedList` | Different | `List` (see "Lists"). | |
| `SectionList` | Same | On `List`, with row types (list.md). | |
| `DrawerLayoutAndroid` | Missing | The navigation package's `Drawer` does the job on both platforms. | S |
| `InputAccessoryView` | Missing | iOS only. | S |
| Third-party native views | Different | `nativeComponent(name, …)` for a Fabric component, `requireNativeView` for an Expo module's. The library's React wrapper can't be used; its JS logic has to be redone (dx.md, "Native views from libraries"). | per library |

## Imperative APIs

docs/styling.md has the details. Core exports RN's own modules, each loaded on first use. The
React-free `react-native` shim (`packages/metro-config/react-native-without-react.js`) also
serves `import { Alert } from "react-native"`, in the app's code as in libraries'.

| RN | Status | Notes | Effort |
|---|---|---|---|
| `Platform`, `PixelRatio`, `NativeModules`, `TurboModuleRegistry`, event emitters | Same | | |
| `Keyboard` | Same | Core's own, a reactive observer. | |
| `BackHandler` | Same | Used by navigation. | |
| `Dimensions`, `useWindowDimensions` | Same | Plus `windowDimensions()`, `screenDimensions()` and `fontScale()` as signals; `useWindowDimensions` is the first. Rotation and font scale checked. | |
| `Appearance`, `useColorScheme` | Same | Plus `colorScheme()` as a signal; `useColorScheme` is the same. App override and system night mode checked. | |
| `Alert`, `Linking`, `Share`, `Vibration`, `ToastAndroid`, `PermissionsAndroid`, `AppState`, `I18nManager` | Same | Checked on device, debug and release. `Vibration` and `Linking.canOpenURL` need the manifest entries any RN app needs. | |
| `AccessibilityInfo`, `Clipboard` | Same | In core (styling.md, "Imperative APIs"); `AccessibilityInfo` Android only for now, plus `screenReaderEnabled()`/`reduceMotionEnabled()` signals. | — |
| `Settings`, `ActionSheetIOS`, `LayoutAnimation`, `UIManager`, `findNodeHandle` | Missing | Not in the shim. `LayoutAnimation` is covered by `layout` transitions. `findNodeHandle` is a `ref` to a host node. | S each |
| `Animated`, `PanResponder`, `Easing` (RN's) | Different | `@vipierozan99/solid-native-animated` and `@vipierozan99/solid-native-gestures` replace them. | |

## Styling and layout

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Style props, Yoga layout, transforms | Same | Passed to Fabric as RN's. | |
| CSS-like values: `boxShadow`, `filter`, gradients, transform and `transformOrigin` strings, `aspectRatio: "16/9"` | Same | RN's converters, run by the renderer. Before, the string forms crashed the view manager. | |
| Typed styles | Same | RN's `ViewStyle`, `TextStyle`, `ImageStyle`; any value may also be a UI value. | |
| Style arrays, falsy entries | Same | Flattened in the renderer. | |
| `StyleSheet.create`, `flatten`, `compose`, `hairlineWidth`, `absoluteFill` | Same | With `setStyleAttributePreprocessor`. A sheet's styles in the same file cost nothing per element (the Babel preset makes them static); one imported from another file costs an effect. | |
| `PlatformColor`, `DynamicColorIOS` | Same | RN's. `PlatformColor` checked on Android; `DynamicColorIOS` unbuilt (iOS). | |
| `accessible`, `accessibilityLabel`, `accessibilityRole`, … | Same | Passed to native. Not audited with TalkBack. | M |
| `aria-*`, `role`, `id`, `tabIndex` aliases | Same | Mapped as RN maps them, once in the renderer for every component (`packages/renderer/src/aria.ts`). | — |
| `testID`, `nativeID`, `onLayout`, `pointerEvents` | Same | | |

## Touch and gestures

docs/gestures.md has the details. It also has a table comparing APIs with RN and RNGH.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| One gesture system | Ahead | Built-ins (Pressable, Text presses, ScrollView, Switch) are RNGH gestures on one per-window host. RN components and RNGH gestures can't fight, because there's no JS responder. | |
| RNGH gestures: tap, long press, pan, pinch, rotation, fling, hover, native, manual | Same | `create*Gesture`. Composition through `simultaneous`, `exclusive`, `competing`. | |
| Gesture callbacks on the UI thread | Same | `"worklet"` callbacks, as with RNGH and Reanimated. | |
| `onStartShouldSetResponder` and the responder system | Different | Removed. `onTouch*` events only observe. Code built on `PanResponder` has to move to gestures. | |
| `keyboardShouldPersistTaps` | Same | For built-ins. Third-party native controls in `never` mode aren't covered. | M |
| Pressable `android_ripple` | Missing | Needs the native ripple drawable on the view (RN's `nativeBackgroundAndroid`). | M |
| Pressable hover | Missing | RN's needs `dispatchPointerEvents`. RNGH's hover gesture is the likely path. | M |
| Host scaling | Unchecked | The host's virtual-children list is sent whole on each change. Measured to 200 pressables; not beyond. | M |

## Animation

docs/animated.md and docs/transitions.md have the details.

| Reanimated | Status | Notes | Effort |
|---|---|---|---|
| Shared values, derived values, animated styles | Different | `createUIValue`, `createUIMemo`, a UI value in any `style`. No `Animated.*` components or hooks. | |
| `withTiming`, `withSpring`, `withDecay`, `withDelay`, `withSequence`, `withRepeat`, `Easing`, `interpolate`, `interpolateColor` | Same | Same names and main options. | |
| `runOnJS`, `useAnimatedReaction` | Different | `scheduleOnRN`, `toJS`. | |
| Reading a shared value synchronously from JS | Different | `readOnUI(x)` in place of `sv.value`: a blocking read, as Reanimated's. `toJS` mirrors it to a signal (animated.md, "API"). | |
| `useAnimatedProps` | Different | No hook: a UI value goes in any prop (`strokeDashoffset` on an SVG circle). | |
| `entering`, `exiting`, `layout`, `sharedTransitionTag`, `Keyframe` | Same | Same props and builders, on a different mechanism. Limits are in transitions.md, "Limitations". | |
| `useAnimatedKeyboard`, `useScrollViewOffset`, `useAnimatedRef`, `measure`, `scrollTo`, `dispatchCommand` | Different | `keyboardHeight()`, `keyboardProgress()`, `createScrollOffset(ref)`, `createUIRef()`; `measure`, `scrollTo` and `dispatchCommand` take the ref in a worklet (animated.md, "Refs"). | |
| Swipe down to close the keyboard (keyboard-controller's `KeyboardGestureArea`) | Same | `KeyboardGestureArea`, Android 11+ (animated.md, "Swipe to dismiss"). | |
| Cost | Same | Even with Reanimated up to 400 animated boxes; fewer dropped frames at 800 and 1,600 (benchmark.md, "Animations against Reanimated"). | |

## Text input

docs/textinput.md has the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Uncontrolled input, events, keyboard props | Same | | |
| Controlled `value` | Different | No `value` prop. Native owns the text; a controller (`onChangeUI`) can refuse or rewrite each change, and JS writes with `setText` through `ref`, which says whether it was applied. | |
| Formatting and masks | Ahead | `onChangeUI` runs on the UI thread, so the raw keystroke is never drawn; `mask`, `filter`, `upperCase`, `maxLength` place the cursor and respect the keyboard's composing word. | |
| `selection` prop | Different | `setSelection` through `ref` (in an effect, if it follows state). | |
| Growing multiline | Ahead | No one-frame flicker (RN relays it out a frame late). | |
| `onKeyPress` for hardware keys | Partial | Soft keyboard only on Android, as in RN. | |
| iOS | Missing | | |

## Lists

docs/list.md has the details.

| FlatList | Status | Notes | Effort |
|---|---|---|---|
| Virtualized vertical list, `onEndReached`, `scrollToIndex`, `scrollToOffset` | Same | `List` recycles slots and creates no views while scrolling. It uses less JS and UI CPU than FlatList (benchmark.md, "Lists against FlatList"), but has a longer p99 tail on the main thread. | |
| `horizontal`, `numColumns` | Same | | |
| `ItemSeparatorComponent`, `ListHeaderComponent`, `ListFooterComponent`, `ListEmptyComponent` | Same | `separator`, `header`, `footer`, `empty`. | |
| `stickyHeaderIndices` | Same | Drawn over the list; the push-out follows scroll events in JS. Vertical, one column, not inverted. | |
| `inverted` (chat) | Same | | |
| `maintainVisibleContentPosition` | Same | In JS, by the first visible row's key; also anchors on measurement. | |
| `viewabilityConfig`, `onViewableItemsChanged` | Same | No `viewabilityConfigCallbackPairs`. | |
| Row types (pools per kind) | Same | `itemType`, as FlashList's `getItemType`. | |

## Navigation

docs/navigation.md has the details.

| React Navigation / Expo Router | Status | Notes | Effort |
|---|---|---|---|
| Native stack (react-native-screens): push, pop, replace, options, Back, swipe back, modal presentations | Same | Options follow React Navigation's names. | |
| Header buttons, custom header views, search bar | Same | `headerLeft`, `headerRight`, `headerTitle`, `headerSearchBarOptions` (navigation.md, "Header views"). | |
| Tabs (bottom, native) | Partial | `Tabs` on react-native-screens' native tabs (a Material bar on Android): icons, badges, colors, lazy tabs, Back to the first tab, reselect pops the stack inside. No JS tab bar or top tabs. | M |
| Drawer | Same | JS on gestures and UI values (navigation.md, "Drawer"). The system's back gesture takes the edge (no exclusion rects). | |
| Deep links, linking config | Partial | `linking` on `Stack`, `Tabs` and `Drawer`: prefixes, path patterns with params and `parse`, query strings, nested navigators, the URL the app opened with. No custom `getStateFromPath`. | S |
| State persistence | Same | `NavigationContainer` with `initialState` and `onStateChange`: the nested state as JSON (navigation.md, "Saving the state"). | |
| Freezing hidden screens | Partial | `freezeOnBlur`: native commits nothing for a hidden screen until it shows (navigation.md, "Hidden screens"). Solid's effects in it still run; React's freeze skips the render too. | |
| File-based routing (Expo Router) | Missing | | L |
| Typed routes | Same | `Stack<Routes>`, `Drawer<Routes>`, `useNavigation<Routes>()`, `useDrawer<Routes>()`. | |

## Native modules and Expo

docs/dx.md, "Libraries" and "Expo", has the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| TurboModules and autolinking | Same | | |
| Libraries that import `react-native` for imperative APIs | Same | Through the shim. React APIs read as `undefined`. | |
| Bottom sheet | Partial | `@vipierozan99/solid-native-bottom-sheet` (bottom-sheet.md): snap points, fling, backdrop, on the UI thread. No scrollable contents handing off the drag, dynamic sizing or modal sheets. | M |
| Libraries whose API is React components or hooks | Missing | For example `react-native-mmkv`'s hooks (its imperative API works). Each needs a Solid wrapper. | per library |
| `react-native-svg` | Same | `@vipierozan99/solid-native-svg` (svg.md): every element and filter react-native-svg draws, touch on shapes, `SvgXml` and `SvgUri`, UI values in number props, `fill`, `stroke` and transforms. No `SvgCss` (`<style>` and classes), `LocalSvg`, or the elements' ref methods (`getBBox`, `toDataURL`). | |
| `@shopify/react-native-skia` | Same | `@vipierozan99/solid-native-skia` (skia.md): every element, its recorder and native view, UI values in any prop animating on the UI thread, loaders as accessors. No `onSize`, offscreen element helpers, or web. | |
| Expo CLI: `expo start`, `prebuild`, config plugins, `export:embed` | Same | | |
| Expo modules with an imperative API | Same | `expo-constants`, `expo-file-system` and `expo-keep-awake` were checked. | |
| Expo modules' native views | Different | `requireNativeView`. `expo-image` and `expo-linear-gradient` were checked. | |
| Expo modules' hooks | Missing | React hooks. Solid equivalents are per module. | per module |
| `expo-router` | Missing | See "Navigation". | L |
| `expo-dev-client`, EAS Build, EAS Update | Unchecked | | M |

## Developer experience

docs/dx.md and docs/devtools.md have the details.

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Metro, HMR, fast refresh | Same | Keeps state above the edited component. | |
| Error overlay (LogBox) | Partial | Shows compile and uncaught errors. Warnings, Solid's and Solid Native's diagnostics included, go only to the Console (by design: docs/diagnostics.md). | S |
| DevTools: Console, Sources, Network | Same | | |
| DevTools: Elements tab, element inspector | Ahead | A live native view tree with editable styles. RN has none. | |
| Component tree and props (React DevTools) | Missing | A Solid tree with signals is planned (devtools.md, "Plan"). | L |
| Performance and Memory tabs | Unchecked | | S |
| New app (`create-expo-app`) | Partial | `pnpm create @vipierozan99/solid-native` copies a template whose packages come from npm (from a checkout, packed into `vendor/`); `--expo` makes it on Expo's tooling, with prebuild in place of `android/` (dx.md, "New app", "Expo"). A todo app was made with it from npm and run on the emulator; what it hit is in TODO.md. | S |
| TypeScript | Same | | |

## Testing

| Feature | Status | Notes | Effort |
|---|---|---|---|
| Unit tests with a fake native side (Jest + RN's preset) | Different | Vitest, not Jest: `@vipierozan99/solid-native-testing/vitest` sets it up (testing.md, "Testing an app"). New apps have it, with a test. | |
| Testing Library (`render`, `screen`, `fireEvent`) | Same | `render` (with `wrapper`), `screen`, `within`, `renderHook`, `userEvent`, the `getBy`/`getAllBy`/`queryBy`/`queryAllBy`/`findBy`/`findAllBy` queries by testID, text, display value, placeholder, label and hint, `fireEvent` (press, long press, pan, text, scroll, layout, any event; RN Testing Library's names such as `fireEvent(el, "changeText", text)` work as written), `waitFor`, `act`, role queries (`getByRole` with name and state, as RN Testing Library's). Hidden views left out of every query, as RN Testing Library's (`includeHiddenElements`). RN Testing Library's matchers (`toBeDisabled`, `toHaveTextContent`, …). `native` drives RN's imperative APIs (alerts, links, Back, tabs). | S |
| E2E (Maestro, Detox) | Partial | The repo's emulator scenario tests (testing.md, L3) aren't packaged for apps. `testID` reaches the accessibility tree, so Maestro should work unchanged; not set up. | S |

## Shipping

| Feature | Status | Effort |
|---|---|---|
| Packages on npm (0.0.1, `@vipierozan99/solid-native-*`) | Same | |
| Release builds (Gradle, R8, Hermes bytecode) | Same | |
| Play Store and App Store builds, EAS Build | Unchecked | M |
| OTA updates (EAS Update, CodePush successors) | Unchecked | M |

## What to do next

In priority order.

1. **iOS** (L). Half the users, and Expo's DX assumes it. It is the main risk: the binding, the
   scheduler, the UI graph and the transitions were made on Android only.
2. **More dogfooding** (S each). 0.0.1 is on npm; what a todo app built on it hit is fixed
   (TODO.md), but for a dropped tap after a List re-binds rows, which didn't reproduce. Build
   the next app, release 0.0.2 with `pnpm release`.
3. **Navigation breadth**. Header views and the drawer are done; a file-based layer (L) is left.
   Shared transitions across screens are done (docs/transitions.md, decisions 28 to 31);
   Android predictive back can't scrub them until react-native-screens supports it.
4. **List breadth**: done (list.md). The list benchmark to run again.
5. **Ecosystem wrappers** (per library). The bottom sheet's scrollable contents.
6. **Testing** (S). The CI emulator job (testing.md, "Order").
7. **Pressable feedback** (M). `android_ripple` and hover.
8. **DevTools' Solid tree** (L). devtools.md, "Plan".
9. **Shipping** (M). A physical device, a store build, OTA updates, the dev client.

Done since this list was first written: RN's imperative APIs, the environment as signals,
`StyleSheet`, `PlatformColor` and RN's style types (styling.md); safe areas in core; refs in
worklets, UI values in any prop and swipe to close the keyboard (animated.md); native bottom
tabs and deep links (navigation.md); SVG (svg.md); Skia (skia.md); testing for apps (testing.md, "Testing an
app").

## Checked on the emulator, Dec 10

Built overnight against the fake native side, then run on the emulator by an e2e test each
(`apps/example/e2e/`). Each passed; one needed a fix.

| What | e2e test |
|---|---|
| `Button`'s title in uppercase (`textTransform`), as Android's | `components.e2e.ts` |
| `measureInWindow` and `measureLayout` on a ref; `ScrollView`'s `scrollToEnd`, `scrollTo`, `flashScrollIndicators` | `layout.e2e.ts` (the "Layout from JS" demo) |
| `Text`'s `onTextLayout`: the lines, again when the text changes | `layout.e2e.ts` |
| `TextInput` warns of `value` (`SN_TEXT_INPUT_VALUE`) at its JSX | `diagnostics.e2e.ts` |
| `TextInput`'s `submitBehavior="submit"`: the return key submits and the keyboard stays up | `todo.e2e.ts` (fails without it) |
| `List`: pull to refresh (`onRefresh`, `refreshing`), `scrollToIndex` with `viewPosition` | `lists.e2e.ts` |
| `List` and `ScrollView`: the momentum events. **Fixed**: they never fired on Android, as core didn't set `sendMomentumEvents` (RN's ScrollView does when a handler is given) | `lists.e2e.ts` |
| Stack: `navigate` back to a screen in the stack, `goBack` from a nested stack's first screen, `setParams` changing the native header's title; `isFocused()` inside tabs | `stack-api.e2e.ts` |
| Drawer: the accessibility tree leaves out the closed drawer, and the screen behind the open one | `drawer.e2e.ts` |

Not checked with TalkBack itself: the accessibility tree (uiautomator's compressed dump) is what
it reads. `onScrollUI` on a List is covered by the refs demo's `createScrollOffset`, the same path.
