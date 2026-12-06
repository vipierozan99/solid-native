# Navigation

`@solid-native/navigation` is a native stack: each screen is a native screen of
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

Not there yet: header buttons and custom header views (`RNSScreenStackHeaderSubview`), search
bars, tabs, freezing hidden screens, transition progress in JS, deep links and state persistence.
