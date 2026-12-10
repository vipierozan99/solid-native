# Navigation

`@vipierozan99/solid-native-navigation` is a native stack, native bottom tabs and a drawer, with
deep links for all three, saving and restoring which screens are open, and freezing hidden
screens.

**The model.** The stack and tabs are react-native-screens' native components driven from Solid,
so transitions, the header, the tab bar and Back are the platform's. JS owns which screens exist
(a signal of entries, rendered with `<For>`); native animates the change and reports what it did
on its own (a tap on a tab, the header's back arrow), which JS follows. The drawer is JS on
gestures and UI values. A screen, once mounted, stays mounted while it's in its navigator. The API follows
React Navigation's, with screens as a prop rather than children.

## Stack

Each screen is a react-native-screens screen: a fragment under a Material toolbar on Android.
The demo is the example's "Native stack" (`--es screen stack`).

```tsx
import { Stack, useNavigation } from "@vipierozan99/solid-native-navigation";

type Routes = { inbox: undefined; message: { id: number } };

<Stack<Routes>
  initial="inbox"
  screenOptions={{ headerStyle: { backgroundColor: "#2c4f7c" }, headerTintColor: "white" }}
  screens={{
    inbox: { component: Inbox, options: { title: "Inbox" } },
    message: { component: Message, options: ({ id }) => ({ title: `Message ${id}` }) },
  }}
/>;

function Message(props: { params: { id: number } }) {
  const nav = useNavigation<Routes>();
  return <Button title="Next" onPress={() => nav.push("message", { id: props.params.id + 1 })} />;
}
```

`useNavigation()` gives `push`, `navigate`, `goBack`, `pop`, `popToTop`, `replace`, `setOptions`,
`setParams`, `canGoBack`, `isFocused` and `routes`.

- `navigate(name, params)` goes back to that screen if it's in the stack (same name and params),
  else pushes it, as a deep link does. `goBack()` is the header's arrow.
- `props.params` is reactive: `setParams` merges into it, and options made from params
  (`options: ({ id }) => …`) follow.
- `isFocused()` is reactive and counts the navigators around: a screen in an unselected tab, or
  under a screen a parent stack pushed, isn't focused. `createEffect(nav.isFocused, (focused) => …)`
  is React Navigation's `useFocusEffect`.
- `initial` takes a list, bottom first, to open deep: `initial={["inbox", { name: "message",
  params: { id: 3 } }]}` opens message 3 with the inbox under it.
- `handleBack` (default true) lets Android's Back pop the stack. It's read at each press, so
  `handleBack={!editing()}` lets a screen with unsaved edits take Back itself.
- A `<Stack>` inside another's screen works: Back pops the inner stack first. On Android the
  inner first screen shows a back arrow that pops the outer screen, so the outer one can set
  `headerShown: false` and leave one header.

**Gotchas.**
- Call `useNavigation()` (and `useTabs()`, `useDrawer()`) in the component's body and keep the
  result: handlers and code after an `await` have no owner to read the context from.
- Read `props.params.id` where it's used (JSX, a memo, a handler). Read once in the body, Solid's
  dev build warns (`STRICT_READ_UNTRACKED`); `untrack(() => props.params.id)` says it's meant.

Options follow React Navigation's native stack: `title`, `headerShown`,
`headerStyle.backgroundColor`, `headerTintColor`, `headerTitleStyle`, `headerShadowVisible`,
`headerBackVisible`, `headerBackTitle`, `headerTransparent`, `presentation` (`push`, `modal`,
`formSheet`, …), `animation`, `gestureEnabled`, `contentStyle`, and `headerConfig` for any other
prop of the header's native component.

### Header views

`headerLeft`, `headerRight` and `headerTitle` (a function) put your own views in the header;
`headerSearchBarOptions` adds react-native-screens' search bar. They're laid out by the native
toolbar, as in React Navigation's native stack:

```tsx
nav.setOptions({
  headerRight: (props) => (
    <Pressable onPress={() => nav.push("compose")} hitSlop={8}>
      <Text style={{ color: props.tintColor, fontSize: 18 }}>+</Text>
    </Pressable>
  ),
  headerSearchBarOptions: {
    placeholder: "Search messages",
    onChangeText: (event) => setQuery(event.nativeEvent.text),
    ref: (bar) => (search = bar), // focus, blur, clearText, setText, cancelSearch
  },
});
```

- A header view is made again only when its function changes, and can read signals. Read its
  props as `props.tintColor`; destructuring reads them once.
- On Android a `headerLeft` hides the toolbar's title; give a `headerTitle` function to show one
  beside it.
- On Android the search bar is a toolbar icon that opens a field over the toolbar; Back closes it
  before popping.

## Tabs

`Tabs` are native bottom tabs: a Material 3 `BottomNavigationView` on Android. The demo is the
example's "Native tabs" (`--es screen tabs`).

```tsx
import { Tabs, useTabs } from "@vipierozan99/solid-native-navigation";

type TabNames = { home: undefined; inbox: undefined; settings: undefined };

<Tabs<TabNames>
  screenOptions={{ tabBarActiveTintColor: "#2c4f7c" }}
  screens={{
    home: { component: Home, options: { title: "Home", icon: { drawable: "ic_tab_home" } } },
    inbox: { component: InboxStack, options: { title: "Inbox", icon: require("./inbox.png") } },
    settings: { component: Settings, options: { title: "Settings", badge: "1" } },
  }}
/>;

const tabs = useTabs<TabNames>(); // selected(), select("settings"), setOptions({ badge: undefined }), isFocused()
```

- Options: `title`, `icon`/`selectedIcon` (`require(…)`, `{ uri }`, or an Android drawable,
  `{ drawable }`), `badge` (`""` for a dot), tint and background colors,
  `tabBarActiveIndicatorColor` (`false` hides the pill), `tabBarLabelVisibility`,
  `tabBarItemTestID`, `popToTopOnReselect`. Props: `initial`, `lazy` (default true: a tab mounts
  when first selected, then keeps its state), `tabBarHidden`, `handleBack`, `linking`.
- Native holds the selection: JS asks for a tab and follows what native reports, taps included.
- Android's Back pops a stack in the selected tab first, then goes to the first tab, then leaves
  (React Navigation's `backBehavior: "initialRoute"`).
- Tapping the selected tab again pops its outermost stack to the first screen
  (`popToTopOnReselect`, default true).
- The content fills the space above the bar and isn't padded for the status bar; use
  `safeAreaInsets()`.
- Not there: a bottom accessory, animating `tabBarHidden`.

## Drawer

`Drawer` (`@vipierozan99/solid-native-navigation/drawer`) is a panel that slides in from the side,
opened by an edge swipe, `open()` or `toggle()`. It's JS on `@vipierozan99/solid-native-gestures`
and `@vipierozan99/solid-native-animated` (optional peers, needed only for this entry point): the
panel follows the finger on the UI thread, so it keeps up while JS is busy. The demo is the
example's "Drawer" (`--es screen drawer`).

```tsx
import { Drawer, useDrawer } from "@vipierozan99/solid-native-navigation/drawer";

type Routes = { inbox: undefined; starred: undefined; settings: undefined };

<Drawer<Routes>
  screens={{
    inbox: { component: Inbox, options: { title: "Inbox" } },
    starred: { component: Starred, options: { title: "Starred" } },
    settings: { component: Settings, options: { title: "Settings" } },
  }}
/>;

function Inbox() {
  const drawer = useDrawer<Routes>();
  return <Button title="Settings" onPress={() => drawer.navigate("settings")} />;
}
```

- `useDrawer()` gives `open`, `close`, `toggle`, `isOpen()`, `selected()`, `navigate(name,
  params?)` (shows the screen and closes the drawer), `setParams`, `params()`, `setOptions`,
  `isFocused()`.
- **Params** are per screen, as in React Navigation's drawer: `initialParams`, then what
  `navigate` passes (replacing) or `setParams` merges. `navigate` without params keeps the
  screen's. Screens stay mounted and follow param changes.
- Props: `initial`, `screenOptions`, `linking`, `drawerPosition` (`left`/`right`), `drawerType`
  (`front`, `slide`, `permanent`), `drawerStyle` (width defaults to min(320, screen width − 56)),
  `overlayColor`, `overlayOpacity`, `swipeEnabled`, `swipeEdgeWidth` (32 dp), `animationConfig`, `handleBack`, `lazy`,
  `onOpenChange`, `drawerContent` (replaces the default list). Options: `title`,
  `drawerActiveTintColor`, `drawerInactiveTintColor`, `drawerActiveBackgroundColor`,
  `drawerItemTestID`.
- For a header, put a `Stack` in the screen with a menu button as `headerLeft` (the demo does).
- A screen reader skips the closed drawer, and the screens behind the open one; test queries
  leave them out too.

**Gotchas.**
- `screens`, `initial`, `drawerPosition`, `drawerType` and `overlayOpacity` are read once. To
  switch to `permanent` on a wide screen, make the drawer again:
  `<Show when={width() >= 768 ? "permanent" : "front"} keyed>{(type) => <Drawer drawerType={type} … />}</Show>`.
  Inside a `NavigationContainer` it restores its screens; outside one it starts from `initial`.
- **Android's back gesture** takes a swipe from the screen's edge (about 24–30 dp), injected
  swipes included, so a drawer edge narrower than that can't be swiped open. The default 32 dp
  leaves a thin strip; the demo uses 48. React Navigation's drawer has the same conflict.
- Gestures in `drawerContent` aren't coordinated with the drawer's own. No `keyboardDismissMode`.

## Deep links

A navigator with `linking` maps a path to its screens. The outermost one gives `prefixes` and
follows the app's URLs (the launch URL and those sent while running). A navigator inside one of
its screens takes the rest of the path, so one URL reaches a screen several navigators deep:

```tsx
// solidexample://demo/tabs/inbox/message/3
<Stack linking={{ prefixes: ["solidexample://"], screens: { menu: "", demo: "demo/:id" } }} … />   // the playground
  <Tabs linking={{ screens: { home: "home", inbox: "inbox", settings: "settings" } }} … />            // in demo "tabs"
    <Stack linking={{ screens: { inbox: "", message: { path: "message/:id", parse: { id: Number } } } }} … />  // in tab "inbox"
```

- A pattern is segments, `:name` for a param, `parse` to convert one; query parameters become
  params too. The longest matching prefix wins; `""` matches only an empty path.
- A stack goes back to a linked screen already in it (same route and params), else pushes it.
  Tabs select the tab; a drawer shows the screen with the link's params.
- The launch URL's screens appear without animating, on top of `initial`, so Back leads out
  through each level.
- `matchPath(path, screens)` matches without a navigator. `getInitialURL` and `subscribe` in the
  config replace RN's `Linking`, as in React Navigation.
- **Setup**: an `intent-filter` for `android.intent.action.VIEW` with the scheme on the main
  activity (the example's `AndroidManifest.xml`). The activity is `singleTask`, so a link to the
  running app comes as an event, not a new activity.
- Not there: building URLs from routes; verified App Links are the app's to set up.

## Saving the state

`NavigationContainer`, around the root navigator, reports which screens are open as JSON and
restores them from it, as React Navigation's `initialState`/`onStateChange`:

```tsx
import { NavigationContainer } from "@vipierozan99/solid-native-navigation";

const saved = await load(); // the app's storage: MMKV, a file, AsyncStorage
<NavigationContainer initialState={saved} onStateChange={(state) => store(state)}>
  <Tabs … />
</NavigationContainer>
```

- The state is a tree: each navigator's routes (`name`, `params`), with the nested navigator's
  state under its route. A stack saves all its routes; tabs and a drawer the ones opened so far.
- A navigator whose saved part doesn't fit its screens (one renamed since) starts from `initial`.
  Restoring isn't a change: `onStateChange` fires from the first real change.
- Params must survive JSON (no functions or class instances).
- An app opened by a deep link usually shouldn't restore: check `Linking.getInitialURL()` first.

## Hidden screens

A screen under the top of a stack, or in an unselected tab, stays mounted and keeps updating:
Solid runs its effects and native clones and lays out its views. A hidden screen costs about
what a shown one does. That matters when something every screen reads changes often (a clock, a
live store).

`freezeOnBlur: true` in a screen's options (or `screenOptions`) freezes its content while it
can't be seen, as React Navigation's option does. A frozen screen's changes stay on the JS side:
no clones, layout or mount, but its effects still run, so it shows the latest state when it's
back. UI values still animate it. Off by default: a frozen screen's `onLayout` and measurements
are as they were when it froze. A stack's screen freezes once a non-transparent screen covers it
and has finished appearing.

On the example's `FreezeBench` (100 texts per screen reading one signal changed every frame,
emulator, debug), 9 hidden screens take a frame from 22.6 ms to 60.1 ms; frozen, to 34.0 ms,
with no extra Fabric work.

## Testing

With `@vipierozan99/solid-native-testing` (testing.md, "Testing an app"): `fireEvent.press` on
what pushes, `native.pressBack()` for Back, `native.pressTab("Inbox")` for a tab item (by
`tabBarItemTestID` or `title`; the bar is native, not in the tree). For deep links, set
`native.linking.initialURL` before `render`, or call `native.openURL(url)`. Queries leave out
covered screens and unselected tabs.

## Setup

The app depends on `react-native-screens` (4.31, for RN 0.88) and
`@vipierozan99/solid-native-navigation`; autolinking builds the native side. MainActivity must set
react-native-screens' fragment factory before `super.onCreate`, or Android restores the screens'
fragments after process death without the JS that owns them, and crashes:

```kotlin
override fun onCreate(savedInstanceState: Bundle?) {
  supportFragmentManager.fragmentFactory = RNScreensFragmentFactory()
  super.onCreate(savedInstanceState)
}
```

## How it works

The package renders the native components react-native-screens' `ScreenStackItem` renders,
without its React code (`nativeComponent`, docs/dx.md "Native views from libraries"):

```
RNSScreenStack
  RNSScreen                       one per entry, activityState 2
    RNSScreenContentWrapper       the screen's component
    RNSScreenStackHeaderConfig    the header; never a screen's first child
```

It loads react-native-screens' module (`RNSModule`), whose mounting listener tells a popped
screen it's going before Fabric removes its views, so it keeps them for the exit animation.

A push or pop changes the entries signal; `<For>` adds or removes one screen and native animates
it. What native pops on its own comes back as events (iOS's swipe back as `onDismissed`).
Android's header arrow comes as `onHeaderBackButtonClicked` with native dismissal off, so JS pops
first and shared transitions start before the slide. Android's system Back goes through
`BackHandler`; a nested stack registers later, so it's asked first.

Each screen's content gets a `SharedTransitionScopeContext`: `sharedTransitionTag`s match only
within a screen and between the two screens of the latest push or pop, and a flight follows the
screen's transition (docs/transitions.md, "Shared transitions").

Not there yet: iOS's bar button items and native menus, and a transition's progress in JS.

## iOS

Not built (CLAUDE.md). What would need work:
- **Tabs** render `RNSTabsHostAndroid`/`RNSTabsScreenAndroid`. iOS's `RNSTabsHostIOS`/
  `RNSTabsScreenIOS` take different props (SF Symbols, `tabBarItem…` appearance); the JS model is
  the same.
- **Deep links** need `AppDelegate` to forward URLs to `RCTLinkingManager` and the scheme in
  `Info.plist`.
- Back is iOS's own (no `BackHandler`), so the tabs' and drawer's Back behavior doesn't apply.
- **The drawer** works the same (it's JS); a left drawer's edge swipe competes with a nested
  stack's swipe back, as in React Navigation.
- **Header views**: RN Screens centers them itself on iOS, with an `alignItems: "center"` header
  style `Stack` doesn't set yet. The search bar is a `UISearchController` on the navigation item.
- On iOS the inner first screen of a nested stack gets no back button from UIKit: keep the outer
  header, or give the inner one a left item.
