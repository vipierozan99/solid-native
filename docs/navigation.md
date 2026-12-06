# Navigation

`@solid-native/navigation` is a native stack and native bottom tabs ("Tabs"), with deep links
for both ("Deep links"). In the stack, each screen is a native screen of
react-native-screens (a fragment under a Material toolbar on Android, a `UINavigationController`
entry on iOS), so transitions, the header and Back are the platform's. The demo is the example's
"Native stack" (`--es screen stack`).

```tsx
import { Stack, useNavigation } from "@solid-native/navigation";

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
  // nav.push("message", { id: 2 }), nav.pop(), nav.popToTop(), nav.replace(…),
  // nav.setOptions({ title }), nav.canGoBack(), nav.isFocused(), nav.routes()
}
```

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
  headerRight: ({ tintColor }) => (
    <Pressable onPress={() => nav.push("compose")} hitSlop={8}>
      <Text style={{ color: tintColor, fontSize: 18 }}>+</Text>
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
alone); it can read signals for its state. `setOptions` can be called in the screen's body. A
string `headerTitle` is the title. On Android the search bar is an icon in the toolbar that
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
import { Tabs, useTabs } from "@solid-native/navigation";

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
  it. Tabs select the linked tab.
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
- Not there: building URLs from routes, state persistence, universal links' verification
  (Android App Links' `autoVerify` and its hosted file are the app's to set up).

## iOS

Not built (CLAUDE.md). What would need work:
- **Tabs** render `RNSTabsHostAndroid` and `RNSTabsScreenAndroid`, Android-only components. iOS
  has `RNSTabsHostIOS` and `RNSTabsScreenIOS`, with different props (icons as SF Symbols or
  images, `tabBarItem…` appearance in its own shape). `Tabs` needs a branch for them; the JS
  model (navStateRequest, onTabSelected, provenance) is the same.
- **Deep links** need the app's `AppDelegate` to forward URLs to `RCTLinkingManager`
  (`application:openURL:options:`, and `continueUserActivity` for universal links), and the
  scheme in `Info.plist`.
- Back is iOS's own (no `BackHandler`); a tab's Back behavior doesn't apply.
- **Header views** are the same subviews on iOS (UINavigationBar items), but RN Screens there
  centers them vertically itself; its header config style adds `alignItems: "center"` on iOS
  only, which `Stack` doesn't set yet. The search bar on iOS is a `UISearchController` (with
  `placement`, `hideWhenScrolling`, `obscureBackground`, a cancel button), set on the
  navigation item rather than shown as a toolbar icon.

## Setup

The app depends on `react-native-screens` (4.31, for RN 0.88) and `@solid-native/navigation`.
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
