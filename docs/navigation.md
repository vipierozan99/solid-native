# Navigation

`@vipierozan99/solid-native-navigation` is a native stack, native bottom tabs ("Tabs") and a drawer
("Drawer"), with deep links for all three ("Deep links"). In the stack, each screen is a native screen of
react-native-screens (a fragment under a Material toolbar on Android, a `UINavigationController`
entry on iOS), so transitions, the header and Back are the platform's. The demo is the example's
"Native stack" (`--es screen stack`).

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
  // nav.push("message", { id: 2 }), nav.navigate(…), nav.goBack(), nav.pop(), nav.popToTop(),
  // nav.replace(…), nav.setOptions({ title }), nav.setParams({ id: 3 }), nav.canGoBack(),
  // nav.isFocused(), nav.routes()
}
```

`navigate(name, params)` goes back to that screen if it's in the stack (same name and params),
else pushes it: React Navigation's `navigate` before 7, and what a deep link does. `goBack()` is
the header's arrow: it pops, or from a nested stack's first screen goes back in the stack around
it. `setParams(params)` merges into the screen's params: `props.params` is reactive, and so
are options made from them (`options: ({ id }) => …`). `isFocused()` is reactive, and as React Navigation's it
counts the navigators around: a screen in an unselected tab, or under a screen a parent stack
pushed, isn't focused. `createEffect(nav.isFocused, (focused) => …)` is React Navigation's
`useFocusEffect`. `useNavigation()` (and `useTabs()`, `useDrawer()`) reads the component's
context: call it in the body and keep the result, as handlers and code after an `await` have no
owner to read it from (the error says so). As any reactive prop, read them in JSX,
a memo or a handler; read once in the component's body (`const id = props.params.id`), Solid's
dev build warns (`STRICT_READ_UNTRACKED`), and `untrack(() => props.params.id)` says it's
meant.

`Stack` props: `screens`, `initial` (default: the first screen), `screenOptions`, `handleBack` (Android's Back pops the
stack while it can; default true; read at each press, so `handleBack={!editing()}` lets a
screen with unsaved edits take Back itself), `linking` ("Deep links"), `style`. `RouteArgs` types
`push`/`replace`'s arguments (the params are optional when the route's may be undefined);
`InitialRoute` is one entry of `initial`.

`initial` also takes a list, bottom first, for a stack that opens deep:
`initial={["inbox", { name: "message", params: { id: 3 } }]}` opens message 3 with the inbox
under it, so Back leads there.

A `<Stack>` inside another's screen works: Back (system and header) pops the inner stack first.
On Android the inner stack's first screen shows a back arrow while the outer stack can go back,
and it pops the outer screen, so the outer screen can hide its own header
(`headerShown: false`) and leave one header. On iOS the inner first screen gets no back
button from UIKit: keep the outer header there, or give the inner one a left item.

Options follow React Navigation's native stack where they overlap: `title`, `headerShown`,
`headerStyle.backgroundColor`, `headerTintColor`, `headerTitleStyle`, `headerShadowVisible`,
`headerBackVisible`, `headerBackTitle`, `headerTransparent`, `presentation` (`push`, `modal`,
`formSheet`, …), `animation`, `gestureEnabled`, `contentStyle`, and `headerConfig` for any other
prop of the header's native component.

### Header views

`headerLeft`, `headerRight` and `headerTitle` (a function) put your own views in the header;
`headerSearchBarOptions` puts react-native-screens' search bar there. They're the header's
subviews (`RNSScreenStackHeaderSubview` of type `left`, `center`, `right`, `searchBar`), laid
out by the native toolbar, as in React Navigation's native stack:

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

A header view is made again only when its function changes (another option changing leaves it
alone); it can read signals for its state. Its props (`tintColor`, a title function's
`children`) follow the options: read them as `props.tintColor`, not destructured, which reads
them once (eslint-plugin-solid's `no-destructure` says so). `setOptions` can be called in the screen's body. A
string `headerTitle` is the title. On Android a `headerLeft` hides the toolbar's title (RN
Screens: the left view takes the navigation icon's place and the title's); give a
`headerTitle` function to show one beside it. On Android the search bar is an icon in the toolbar that
opens a search field over it; Back closes it before popping, unless
`disableBackButtonOverride`. Its options are react-native-screens' (`placeholder`,
`autoCapitalize`, `inputType`, colors, `onChangeText`, `onSearchButtonPress`, `onFocus`,
`onBlur`, `onOpen`, `onClose`, …). The example's stack has a `+` button, a search bar that
filters the inbox, and a star toggle in the message's header (e2e/header.e2e.ts).

## Tabs

`Tabs` are native bottom tabs: react-native-screens' tabs host, a Material 3
`BottomNavigationView` on Android (UITabBarController on iOS, unbuilt). The demo is the example's
"Native tabs" (`--es screen tabs`).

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

const tabs = useTabs<TabNames>(); // tabs.selected(), tabs.select("settings"), tabs.setOptions({ badge: undefined }), tabs.isFocused()
```

- Options: `title`, `icon` and `selectedIcon` (an image, `require(…)` or `{ uri }`, or an
  Android drawable by name, `{ drawable }`), `badge` (`""` for a dot), `tabBarActiveTintColor`,
  `tabBarInactiveTintColor`, `tabBarBackgroundColor`, `tabBarActiveIndicatorColor` (`false` hides
  the pill), `tabBarLabelVisibility`, `tabBarItemTestID`, `tabBarAccessibilityLabel`,
  `popToTopOnReselect`. `Tabs` props: `initial`, `lazy` (default true: a tab's content mounts when
  it's first selected, then stays mounted with its state), `tabBarHidden`, `handleBack`,
  `linking`.
- Native holds the selection. JS asks for a tab with the host's `navStateRequest` (the key, and
  the provenance of the last state native reported); native reports every change, taps
  included, as `onTabSelected`, which JS follows.
- Android's Back: a stack in the selected tab pops first (it registers later, so it's asked
  first); then Back goes to the first tab; on the first tab, it goes on (React Navigation's
  `backBehavior: "initialRoute"`).
- Tapping the selected tab's item again pops the stack in it to its first screen, through a
  context the tab gives its content (`popToTopOnReselect`, default true). A stack hides it from
  the stacks in its own screens, so only the outermost one in the tab pops. Native's own
  scroll-to-top on reselect is left on.
- The content fills the space above the bar; it isn't padded below the status bar
  (`safeAreaInsets()`), as with a hidden header.
- Checked on the emulator (`apps/example/e2e/tabs.e2e.ts`): switching tabs by the bar and by
  `select`, a tab's state kept while another shows, Back through the inbox's stack then to Home,
  reselect popping the inbox's stack. Two taps that never reach JS as touches count as inputs for
  the tests' `idle()`: the header's back arrow and `topTabSelected`.
- Not there: iOS (below), a bottom accessory, `tabBarHidden` animation, per-tab colors on iOS.

## Drawer

`Drawer` (`@vipierozan99/solid-native-navigation/drawer`) is React Navigation's drawer: a panel that slides in
from the side over the screens (or pushes them), opened by a swipe from the edge, `open()` or
`toggle()`. It is JS, on @vipierozan99/solid-native-gestures and @vipierozan99/solid-native-animated (optional peers of the
package, needed only for this entry point): the panel follows the finger and springs on the UI
thread, so it keeps up while JS is busy. The demo is the example's "Drawer" (`--es screen drawer`).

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

- `useDrawer()` gives `open`, `close`, `toggle`, `isOpen()`, `selected()`, `navigate(name, params?)`
  (shows the screen and closes the drawer), `setParams`, `params()`, `setOptions` and
  `isFocused()`.
- **Params.** Each screen keeps its own, as in React Navigation's drawer: its `initialParams`, then
  those `navigate` passes (replacing them) or `setParams` merges in. `navigate` without params
  keeps the screen's, so picking it in the drawer's list shows it as it was. The component gets
  them as `props.params` and follows their changes without being made again (it stays mounted);
  `options` can be a function of them. A deep link's params become the screen's. A screen whose
  params are required and that has no `initialParams` has `undefined` until it's given some.
- Props: `initial` (default: the first screen), `screenOptions`, `linking` ("Deep links"),
  `drawerPosition` (`left` or `right`), `drawerType` (`front` over the screens, `slide`
  pushing them, `permanent` always shown beside them), `drawerStyle` (its `width` defaults to
  min(320, screen width - 56)), `overlayColor`, `overlayOpacity`, `swipeEnabled`,
  `swipeEdgeWidth` (32 dp), `animationConfig` (a spring), `handleBack`, `lazy`, `onOpenChange`,
  `drawerContent` (replaces the default list of screens; it gets the navigation and the screens
  with their options). `screens`, `initial`, `drawerPosition`, `drawerType` and
  `overlayOpacity` are read when it's made. For a drawer that's permanent on a wide screen,
  make it again when that changes, keyed on the type:
  `<Show when={width() >= 768 ? "permanent" : "front"} keyed>{(type) => <Drawer drawerType={type} … />}</Show>`.
  In a `NavigationContainer` ("Saving the state"), a navigator made again where one was
  restores its screens and their state; outside one it starts again from `initial`.
- Closed, a swipe opens it only from the edge; open, a swipe anywhere drags it. A tap on the
  overlay and Android's Back close it.
- A screen reader skips the closed drawer, and the screens behind the open one
  (`importantForAccessibility: "no-hide-descendants"`, `accessibilityElementsHidden` on iOS), as
  React Navigation's; tests' queries leave them out too. Not a permanent drawer.
- Options: `title` (the item's label), `drawerActiveTintColor`, `drawerInactiveTintColor`,
  `drawerActiveBackgroundColor`, `drawerItemTestID`.
- A screen that wants a header puts a `Stack` in it, with a menu button as `headerLeft` (the
  demo). On Android RN Screens drops the toolbar's title when there's a left view, so the demo
  shows its title through `headerTitle` too.
- **The system's back gesture.** With Android's gesture navigation, a swipe from the screen's
  edge is the system's Back, over about 24 to 30 dp (it was 30 dp on the emulator), and
  injected swipes too. A drawer whose edge is narrower than that can't be swiped open; the
  default 32 dp leaves a thin strip. The demo uses 48. React Navigation's drawer has the same
  conflict. Android lets an app take up to 200 dp of each edge back from the system
  (`View.setSystemGestureExclusionRects`); that needs a native view and isn't done.
- Checked on the emulator (`apps/example/e2e/drawer.e2e.ts`): the menu button opens it and an item
  navigates and closes it; a swipe from the edge opens it, and the overlay and Back close it;
  `navigate()` from a screen switches screens, and the settings screen shows its
  `initialParams` from the list and the params `navigate` gave it from the inbox.
- Not there: `keyboardDismissMode`,
  gestures in `drawerContent` that conflict with the drawer's own (they aren't coordinated).

## Deep links

A navigator with `linking` maps a path to its screens. The outermost one gives `prefixes` and
follows the app's URLs: the one it opened with (`Linking.getInitialURL()`) and those it's sent
while running (`Linking`'s `url` event). A navigator inside one of its screens takes the rest of
the path, so one URL can reach a screen several navigators deep:

```tsx
// solidexample://demo/tabs/inbox/message/3
<Stack linking={{ prefixes: ["solidexample://"], screens: { menu: "", demo: "demo/:id" } }} … />   // the playground
  <Tabs linking={{ screens: { home: "home", inbox: "inbox", settings: "settings" } }} … />            // in demo "tabs"
    <Stack linking={{ screens: { inbox: "", message: { path: "message/:id", parse: { id: Number } } } }} … />  // in tab "inbox"
```

- A pattern is segments, `:name` for a param; `parse` turns a param's string into a value.
  Query parameters become params too. The longest pattern that matches the path's start wins;
  `""` matches only an empty path (the navigator's home). What's left goes to the navigators in
  the matched screen.
- A stack goes back to a linked screen that's already in it (same route, same params), else pushes
  it. Tabs select the linked tab; a drawer shows the linked screen, with the link's params.
- `matchPath(path, screens)` gives the match without a navigator (`LinkMatch`: `name`,
  `params`, and the `rest` of the path).
- The first URL's screens appear without animating (`stackAnimation: "none"` until they've
  appeared, so their pop still animates). The stack's `initial` screens are under them, so
  Back leads out through each level.
- `getInitialURL` and `subscribe` in the config replace React Native's `Linking`, as in React
  Navigation (tests use them).
- The app declares its scheme: an `intent-filter` for `android.intent.action.VIEW` with the
  scheme on the main activity (the example's `AndroidManifest.xml`). The activity is
  `singleTask` (RN's template), so a link to the running app comes as an event, not a new
  activity.
- Checked on the emulator (`apps/example/e2e/tabs.e2e.ts`): `solidexample://demo/tabs/inbox/message/3`
  opened the app on message 3, in the inbox tab, in the tabs demo, with Back leading to the inbox,
  Home and the menu in turn; `solidexample://demo/stack/message/5` sent to the running app pushed
  message 5, and `…/demo/stack` then went back to the inbox. The e2e driver has `openURL` and
  `sendURL`.
- Not there: building URLs from routes, universal links' verification
  (Android App Links' `autoVerify` and its hosted file are the app's to set up).

## Saving the state

`NavigationContainer`, around the app's root navigator, reports which screens are open as JSON,
and restores them when it's given that JSON back, as React Navigation's container does with
`initialState` and `onStateChange`:

```tsx
import { NavigationContainer, type NavigationState } from "@vipierozan99/solid-native-navigation";

const saved = await load(); // the app's storage: MMKV, a file, AsyncStorage
<NavigationContainer initialState={saved} onStateChange={(state) => store(state)}>
  <Tabs … />
</NavigationContainer>
```

- The state is a tree: each navigator's routes (`name`, `params`), and the state of the navigator
  inside a route's screen under it (`state`). A stack has all its routes; tabs and a drawer have
  the selected one and those opened so far (a drawer with their params). One navigator per
  screen is saved.
- Each navigator restores its part if it fits its screens, and starts from `initial` if it
  doesn't (a screen renamed or removed since it was saved). Restoring isn't a change:
  `onStateChange` is called from the first change on.
- Params are saved as they are: they have to survive JSON (no functions or class instances).
- Deep links are the navigators' own (`linking`). An app opened by a link usually shouldn't
  restore: check `Linking.getInitialURL()` first, as React Navigation's docs do.
- Outside a container nothing is saved, and navigators work as before.
- Checked on the emulator (`apps/example/e2e/tabs.e2e.ts`): the Tabs demo keeps its state in
  memory, and its Remount makes the tabs again from it; message 1, pushed in the inbox tab before,
  is there after, and Back pops it.

## Hidden screens

A screen under the top of a stack, or in a tab that isn't selected, stays mounted, and keeps
updating: Solid runs its effects when what they read changes, and native clones and lays out
its views. `freezeOnBlur: true` in a screen's options (Stack, Tabs, Drawer; or in
`screenOptions` for all) freezes its content while it can't be seen, as React Navigation's
option does:

- A stack's screen freezes once a screen that isn't transparent covers it and has finished
  appearing (both show during a push); a tab, or a drawer's screen, while another is selected.
- Frozen, its views' changes stay on the JS side (the renderer's `setFrozen`): no clones, no
  layout, no mount. Solid still runs its effects, so it stays current, and native gets
  everything in the commit that shows it again. UI-thread values still animate it.
- Off by default, as in React Navigation: a frozen screen's `onLayout` and measurements are as
  they were when it froze.

Measured (`FreezeBench.tsx`: `--es screen freeze --es scenario <hidden>`, `[FreezeBench]` in
logcat): a stack of screens with 100 texts each, all reading one signal changed every frame;
the time from the change to the end of the native commit, on the emulator, debug build:

| Hidden screens | Per frame | Native commit | Nodes cloned |
|---|---|---|---|
| 0 | 22.6 ms | 20.5 ms | 206 |
| 4 | 39.7 ms | 29.4 ms | 1018 |
| 9 | 60.1 ms | 39.7 ms | 2033 |

A hidden screen costs what a shown one does, about half in JS (effects) and half in Fabric
(clones, layout, mount). It matters when something every screen reads changes often (a clock,
a live store); a change on a user's action costs once. With `freezeOnBlur` (`<hidden>-freeze`):

| Hidden screens | Per frame | Native commit | Nodes cloned |
|---|---|---|---|
| 4, frozen | 30.5 ms | 24.2 ms | 209 |
| 9, frozen | 34.0 ms | 23.6 ms | 209 |

The Fabric half is gone; the effects still run (about 1 ms a screen here). Checked on the
emulator (`apps/example/e2e/freeze.e2e.ts`): the covered screens show the last value once
they're on top again, read from native's accessibility tree.

## Testing

With `@vipierozan99/solid-native-testing` (testing.md, "Testing an app"), a test drives the
navigators as a user does: `fireEvent.press` on what pushes, `native.pressBack()` for Android's
Back (header back arrow included), `native.pressTab("Inbox")` for a tab bar item (by
`tabBarItemTestID` or `title`; native draws the bar). Deep links: set `native.linking.initialURL` before `render` for the URL the app opens with, `native.openURL(url)` for one sent while it runs. Queries leave out what the user can't see:
a stack's covered screens and unselected tabs.

## iOS

Not built (CLAUDE.md). What would need work:
- **Tabs** render `RNSTabsHostAndroid` and `RNSTabsScreenAndroid`, Android-only components. iOS
  has `RNSTabsHostIOS` and `RNSTabsScreenIOS`, with different props (icons as SF Symbols or
  images, `tabBarItem…` appearance in its own shape). `Tabs` needs a branch for them; the JS
  model (navStateRequest, onTabSelected, provenance) is the same.
- **Deep links** need the app's `AppDelegate` to forward URLs to `RCTLinkingManager`
  (`application:openURL:options:`, and `continueUserActivity` for universal links), and the
  scheme in `Info.plist`.
- Back is iOS's own (no `BackHandler`); a tab's Back behavior doesn't apply, nor the drawer's.
- **The drawer** is JS on gestures and UI values, so it works the same on iOS, where nothing
  native would do (UIKit has no drawer). iOS's own edge swipe is the stack's swipe back, inside a
  screen's stack: a left drawer's edge swipe and a nested stack's swipe back compete there, as
  they do in React Navigation.
- **Header views** are the same subviews on iOS (UINavigationBar items), but RN Screens there
  centers them vertically itself; its header config style adds `alignItems: "center"` on iOS
  only, which `Stack` doesn't set yet. The search bar on iOS is a `UISearchController` (with
  `placement`, `hideWhenScrolling`, `obscureBackground`, a cancel button), set on the
  navigation item rather than shown as a toolbar icon.

## Setup

The app depends on `react-native-screens` (4.31, for RN 0.88) and `@vipierozan99/solid-native-navigation`.
Autolinking builds the native side. On Android, MainActivity sets react-native-screens' fragment
factory before `super.onCreate`, as its README says: Android would otherwise restore the
screens' fragments after the process dies, without the JS that owns them, and crash.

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

The package also loads react-native-screens' module (`RNSModule`), as its own JS does on import.
On Android the module installs a mounting listener that tells a popped screen it's going before
Fabric removes its views, so the screen keeps them for its exit animation. Without it, a popped
screen slid out empty.

JS owns the stack. A push or pop changes the entries (a signal), `<For>` adds or removes one
screen, and native animates the change; the screens below stay mounted. What native pops on its
own comes back as events: iOS's back button, swipe back and modal swipe-down as `onDismissed`.
Android's toolbar arrow comes as `onHeaderBackButtonClicked`: native dismissal is off
(`nativeBackButtonDismissalEnabled={false}`), so JS pops first, and shared transitions start
before the slide. Android's system Back goes through `BackHandler`, which pops while the stack
can and then lets Back through. A stack inside a screen of another registers later, so it gets
Back first.

Each screen's content gets a `SharedTransitionScopeContext` (from core): `sharedTransitionTag`s
match only within a screen and between the two screens of the latest push or pop, and a flight
between them follows the screen's transition (docs/transitions.md, decisions 30 and 31).

Not there yet: iOS's bar button items (`headerRightBarButtonItems`, native menus), freezing
hidden screens, transition progress in JS, and state persistence.
