# Gestures

Solid Native has one gesture system: [react-native-gesture-handler] (RNGH) 3.5, driven from
Solid through `@solid-native/gestures`. Every built-in interactive component (`Pressable`,
`ScrollView`, `<Text onPress>`, `Switch`) is a gesture in that system, so they all arbitrate
with each other, and with your gestures, in one place: natively.

This page has how touch works now, how it differs from React Native with RNGH and Reanimated,
then the design record: how it was built, what was checked on device, the decisions with their
alternatives, and a status table.

[react-native-gesture-handler]: https://docs.swmansion.com/react-native-gesture-handler/

## Why one system

React Native ships two arbitrators, and RNGH adds a third:

- **The JS responder** (`Pressable`, `Touchable*`, `<Text onPress>`, PanResponder): negotiated
  in JS through `onStartShouldSetResponder` and friends, a touch or more behind native.
- **RNGH**: native recognizers with explicit relations (`simultaneousWith`, `requireToFail`,
  `block`).
- **Native views** (ScrollView, TextInput, WebView): the platform's own touch interception.

They meet in one place: when an RNGH handler activates, its root view cancels the JS
responder. Everything else is undefined, which is where the familiar bugs come from:

1. A responder `Pressable` inside an RNGH pan or swipeable highlights, or fires `onPress`,
   before RNGH cancels it.
2. Relations only name RNGH gestures: a pan can't wait for an RN `Pressable`, and the responder
   can't block an RNGH gesture.
3. A plain ScrollView isn't in RNGH's world unless it's swapped for RNGH's: `simultaneousWith`
   a scroll view is impossible, and a pan in a list fights it.
4. A `Modal` is a window of its own; without a root view in it, gestures there do nothing
   (Android).

In React Native these are hard to avoid because third-party JS components bring their own
responder code. Solid Native has no such components: React components can't run under Solid,
and every responder user in this repo was ours (`Pressable` through `Pressability`, `Switch`,
`Modal`, and `@solid-native/animated`'s `pan`). So the conflict was designed out instead of
managed: all of them moved onto RNGH, and the responder was removed.

## Design rules

1. **Every interactive built-in is an RNGH gesture.** `Pressable` is a gesture-driven press
   state machine; `ScrollView` always has a Native gesture; `<Text onPress>`, outer text or span, is a
   virtual child of the window's gesture host; `Switch` has a Native gesture. There's no "RN version"
   of a component to mix in by mistake.
2. **Built-ins' gestures can be named.** `ScrollView` takes `gesture` (a Native gesture you
   create) so your pan can be `simultaneousWith` it or `requireToFail` it; `Pressable` takes
   `simultaneousWith` / `requireToFail` / `block`.
3. **Defaults that can't fire late.** A press inside a scroll view or a pan is cancelled the
   moment the outer gesture activates; `onPress` only fires on release when nothing else has
   claimed the touch.
4. **The root view is built in.** The renderer wraps every surface in RNGH's root view, and
   `Modal` wraps its window's content. Apps never write `GestureHandlerRootView`.
5. **No responder.** The renderer's port of RN's responder is gone, so nothing can claim a
   touch outside RNGH's arbitration. Raw `onTouchStart/Move/End` stay: they observe and can't
   claim a touch, so they can't conflict (the element inspector and `keyboardShouldPersistTaps`
   use them).
6. **Our API, RNGH's engine.** Apps import `@solid-native/gestures`, never RNGH's JS. If RNGH's
   protocol changes, or something better comes along, only the package's internals change.

What design can't remove: third-party native views with their own touch handling (maps,
WebView) can be wrapped in a Native gesture so relations work, but an Android view that
ignores `requestDisallowInterceptTouchEvent` still misbehaves; system gestures (iOS edge
swipe, Android predictive back) are only partly coordinated; two scroll views on the same
axis need an explicit relation, because that ambiguity is real.

## Compared with React Native, RNGH and Reanimated

For someone coming from an RN app with RNGH and Reanimated. Animation values (shared values,
animated styles) are compared in docs/animated.md, "Compared with Reanimated".

### What you write

| In RN + RNGH + Reanimated | In Solid Native |
|---|---|
| `<GestureHandlerRootView>` at the app root, and again inside each `Modal` (Android) | Nothing: every surface and every `Modal` has one |
| RNGH 3 hooks (`usePanGesture({...})`) or RNGH 2's builder (`Gesture.Pan().onUpdate(...)`) | `createPanGesture({...})`, RNGH 3's config names and callbacks (`onBegin`, `onActivate`, `onUpdate`, `onDeactivate`, `onFinalize`); no builder |
| `Gesture.Simultaneous`, `Gesture.Exclusive`, `Gesture.Race` / RNGH 3's composition hooks | `simultaneous(...)`, `exclusive(...)`, `competing(...)` |
| `GestureDetector` from RNGH | `GestureDetector` from `@solid-native/gestures` (one gesture, one native child) |
| Callbacks become worklets when Reanimated is installed | A callback runs on the UI thread only if it's marked `"worklet"`; all of a gesture's callbacks are worklets, or none (mixing throws) |
| `runOnJS(fn)(...)` / `scheduleOnRN` | `scheduleOnRN(fn, ...)` from `react-native-worklets` |
| Shared values in gesture config | Plain values or getters; a getter that changes sends the new config |
| RN `Pressable`, `Touchable*`, RNGH's `Pressable`, `RectButton`, `BorderlessButton` | `Pressable` (core), which is already a gesture. No `Touchable*`, no RNGH buttons |
| RNGH's `ScrollView` / `FlatList` (to relate a gesture to scrolling) | Core's `ScrollView` and `List`: already gestures. Pass `gesture={createScrollGesture()}` to name it in a relation |
| `simultaneousHandlers={ref}` / `waitFor={ref}` on RNGH components | `simultaneousWith`, `requireToFail`, `block` on gestures and on `Pressable`, taking gestures |
| RNGH's `Swipeable`, `DrawerLayout` | Not provided: build them from `createPanGesture` (the swipe-row and sheet demos) |
| `PanResponder`, `onStartShouldSetResponder` and the other `onResponder*` props | Not supported: there's no responder. The props do nothing. Use a gesture |
| `onTouchStart` / `Move` / `End` / `Cancel` | The same, observe-only. They can't claim a touch; a gesture activating cancels them |
| `Pressable`'s `focusable`, `onFocus`, `onBlur` | The same: focusable by default, Enter or the D-pad presses the focused one |
| `keyboardShouldPersistTaps`, `keyboardDismissMode` | The same props and modes |
| RNGH's jest utilities (`fireGestureHandler`) | `FakeGestureHandler` from `@solid-native/gestures/testing`, installed for every test file |

### How it behaves differently

- **One arbitration.** In RN, a responder `Pressable` inside an RNGH pan can show pressed, or
  even fire, before RNGH cancels it, and RNGH relations can't name it. Here every press, scroll
  view, switch and text link is an RNGH handler, so relations name any of them, and a press
  ends without `onPress` the moment anything else activates.
- **A scroll view is always a gesture.** RN's plain `ScrollView` is outside RNGH's world unless
  swapped for RNGH's; here it's the only kind.
- **Nested presses:** the innermost presses, as with RN's responder, but decided among RNGH's
  taps: an inner press that begins makes the outer one yield for that touch.
- **A switch keeps its drag.** Its gesture activates on touch down and can't be interrupted, as
  RNGH's own `Switch`; RN's plain `Switch` inside an RNGH swipe can lose it.
- **Pressable text** is hit-tested natively per span, as in RN; its tap is an RNGH handler
  rather than a responder.
- **`keyboardShouldPersistTaps="never"`** blocks presses and `Switch` toggles inside, as RN does,
  but not a third-party native control that has no gesture of ours (see "Keyboard taps").
- **No Reanimated.** Worklet callbacks run on the UI thread through `@solid-native/animated`'s
  event listener, not Reanimated's event handlers. Reanimated isn't installed, and its hooks
  don't exist here.
- **Focus is RN's.** A `Pressable` is `focusable` by default, and `onFocus` / `onBlur` report
  keyboard, D-pad and TV focus. On Android a focusable view is clickable, so Enter or the
  D-pad's center on the focused one fires `onPress` (only `onPress`, as in RN: no press in or
  out), through the same click path as TalkBack's double tap. A touch doesn't focus it, and
  doesn't click: RN's views take touches without Android's click handling, so a tap presses
  once, through the tap gesture.
- **Not yet:** `Pressable`'s `android_ripple` and hover (`onHoverIn`, `onHoverOut`); iOS, which
  has never been built. For hover, RNGH's Hover gesture is the likely route: RN's own hover on
  Android needs pointer events, which are off by default (`ReactFeatureFlags.dispatchPointerEvents`).

### What stays the same

RNGH's native layer does the recognizing, unchanged: its recognizers, orchestrator, root view
and detector view, and RNGH 3's gesture kinds, config options, states and event payloads. So
RNGH's docs on what a config option does apply. The package pins RNGH `~3.5.1`; a test fails
when the RNGH files it mirrors change.

## How it works

RNGH 3 has three layers. We keep its native layer and replace its React layer:

| Layer | RNGH 3 | Solid Native |
|---|---|---|
| Recognizers, orchestrator, root view, detector view | Kotlin / Obj-C | RNGH's, unchanged |
| Detector shadow node (lays the detector out as its children's bounding box) | shared C++ | RNGH's, unchanged |
| Turbo module protocol (`RNGestureHandlerModule`) | codegen spec | called directly |
| Gesture objects, config, relations, event → callback state machine | React hooks | Solid primitives (`createPanGesture`, ...) |
| `GestureDetector`, root view, `Pressable`, `ScrollView` wrapper | React components | Solid components |

Inside a surface, the host tree is:

```
RNGestureHandlerRootView        (Android; the surface wrapper)
└─ RNGestureHandlerDetector     the window's gesture host: Pressable and <Text onPress> taps,
   │                            as virtual children keyed by view tag
   └─ the app
      ├─ RNGestureHandlerDetector   a GestureDetector of yours, or a ScrollView's
      │  └─ its one child view
      └─ ...
```

A `Modal` has the same wrapper inside its window. DevTools' tree and `FakeFabric.root()` leave
the wrapper out.

### The protocol (RNGH 3.5.1, read from its source)

- Turbo module `RNGestureHandlerModule`: `createGestureHandler(name, tag, config)`,
  `setGestureHandlerConfig(tag, config)`, `updateGestureHandlerConfig(tag, config)`,
  `configureRelations(tag, {waitFor, simultaneousHandlers, blocksHandlers})`,
  `dropGestureHandler(tag)`, `flushOperations()`, `getModuleId()`,
  `installUIRuntimeBindings()`. Calls are queued natively and applied on `flushOperations`;
  like RNGH's JS, we batch a task's calls and flush once in a microtask.
- Host component `RNGestureHandlerDetector`, props `handlerTags`, `moduleId`,
  `virtualChildren: [{handlerTags, viewTag}]`, and `display: contents` style. Native attaches
  the handlers when it gets the tags; a Native gesture attaches to the detector's only child.
- Events go to the detector view. Their names depend on the handler config's
  `dispatchesReanimatedEvents`: `topGestureHandlerEvent` / `...StateChange` / `...TouchEvent`
  when false, `topGestureHandlerReanimatedEvent` / `...ReanimatedStateChange` /
  `...ReanimatedTouchEvent` when true. Payload `{handlerTag, state, oldState?, handlerData}`
  (touch events: `{handlerTag, eventType, allTouches, changedTouches, ...}`).
- Host component `RNGestureHandlerRootView` (Android only; iOS attaches its root recognizer to
  the RN surface by itself), prop `moduleId`.
- Manual activation: globals `_setGestureStateAsync(tag, state)` on the JS runtime and
  `_setGestureStateSync` on the UI runtime (when RNGH is built with worklets).

### UI-thread callbacks without Reanimated

RNGH runs worklet callbacks on the UI thread through Reanimated's event handlers. We don't use
Reanimated, but we don't need it: `@solid-native/animated` already listens to any Fabric event
on the UI runtime (`on<Event>UI` props, `SolidUIModule`'s `EventListener`), synchronously, on
the thread that dispatches it. A gesture whose callbacks are worklets sets
`dispatchesReanimatedEvents: true`, and its detector gets `onGestureHandlerReanimatedEventUI`
(and the state-change and touch variants): one worklet that runs the same event → callback
state machine as the JS path, on the UI runtime. The events are consumed there and never
reach JS.

A gesture's callbacks are either all worklets (UI thread) or all plain functions (JS). Mixing
them throws, as RNGH's `runOnJS` is all-or-nothing too. From a worklet callback, call JS with
`scheduleOnRN`.

### The API

```tsx
import { createPanGesture, createTapGesture, exclusive, GestureDetector } from "@solid-native/gestures";

const x = createUIValue(0);
const pan = createPanGesture({
  activeOffsetX: [-10, 10],
  onUpdate: (e) => {
    "worklet";
    x.set(e.translationX);
  },
  onDeactivate: (e) => {
    "worklet";
    x.set(withSpring(0, { velocity: e.velocityX }));
  },
});
const tap = createTapGesture({ numberOfTaps: 2, onActivate: () => setLiked(true) });

<GestureDetector gesture={exclusive(tap, pan)}>
  <View style={{ transform: [{ translateX: x }] }} />
</GestureDetector>
```

- `create<Kind>Gesture(config)` for Pan, Tap, LongPress, Fling, Pinch, Rotation, Hover, Native
  and Manual: RNGH 3's config names and event shapes, so its docs apply. The handler lives as
  long as the owner (the component) that created it.
- Config is read reactively: a getter or a `props` read that changes sends the new config.
  Callbacks are read when an event arrives.
- Relations: `simultaneousWith`, `requireToFail`, `block` take gestures (or arrays).
  Composition: `simultaneous(...)`, `exclusive(...)`, `competing(...)`, as RNGH's
  `useSimultaneousGestures` and friends.
- `GestureDetector` takes one gesture (single or composed) and one child.
- `GestureStateManager.activate/fail/deactivate(handlerTag)` for manual activation.

### Built-ins on top

- **Pressable** (`createPress` in `packages/core/src/press.ts`): a Tap gesture that never fails
  on its own (`maxDuration` at INT32_MAX, `shouldCancelWhenOutside: false`). Its begin and
  touch events drive RN's press state machine: press in after `unstable_pressDelay`, press out
  when the finger leaves the retention rect and back in when it returns, long press after
  `delayLongPress`, a 130 ms minimum pressed state. The tap recognizing on release is
  `onPress`. If any other gesture activates (a scroll, a swipe, a switch), RNGH cancels the
  tap and the press ends without `onPress`: a press can't fire after something else took the
  touch. `simultaneousWith`, `requireToFail` and `block` props relate it to your gestures. The
  tap is on the pressable's view, a virtual child of the window's gesture host (decision 7).
- **Nested presses**: RNGH begins every tap under the finger, so a pressable inside another
  would press both. Each press provides a scope to the presses inside it; one that begins makes
  the ones around it yield for that touch, whichever began first. Only the innermost presses,
  as with RN's responder.
- **ScrollView**: the scroll view is the only child of a detector with a Native gesture (yours,
  through `gesture`, or `createScrollGesture()`), with `disallowInterruption` and
  `shouldCancelWhenOutside: false` (spike findings). On Android with a `RefreshControl`, the
  detector's child is the refresh layout, and RNGH attaches the gesture to the scroll view in
  it; the refresh layout gets a Native gesture of its own, as a virtual child, which blocks the
  scroll's, as RNGH's `RefreshControl` does (RNGH fails it once the list scrolls).
- **Text onPress**: the text's tap, outer text or nested span, is a virtual child
  (`virtualChildren: [{viewTag, handlerTags}]`) of the window's gesture host, an intercepting
  detector the root view holds around the app (`attachVirtualGesture`). RNGH hit-tests spans
  by the tag under the finger, wherever the detector is (decision 7). A text that doesn't
  press is its node and nothing else.
- **Modal**: its content is in a root view of its own (a separate native window).
- **Switch**: a Native gesture that activates on touch (`shouldActivateOnStart`,
  `disallowInterruption`), so a scroll or swipe around doesn't take its drag.
- **Every surface** renders in a root view and its gesture host, the dev overlay included
  (decision 4). DevTools' tree and `FakeFabric.root()` show the app below them
  (`FakeFabric.surface()` has them).

### Keyboard taps

RN's `ScrollView` claims the responder for a tap while the keyboard is up, and its
`keyboardShouldPersistTaps` decides what that tap does. With no responder, the scroll view
watches its raw touch events instead (`keyboard-taps.ts`), and tells the presses inside through
a context:

- A touch that starts with a focused input and the keyboard up, not on a text input, and ends
  within 10 px of where it started without a cancel, is a tap. RNGH cancels the JS touch when a
  gesture activates, and a drag past the slop is a scroll.
- `never` (the default): a press inside fails its tap when it begins (`GestureStateManager.fail`),
  so nothing presses, and the tap hides the keyboard. `handled`: a press that begins marks the
  tap handled, and the keyboard stays. `always`: the scroll view does nothing.
- The decision waits a turn (`setTimeout(0)`) for the gesture events of the same touch. A tap
  that moved focus to another input leaves the keyboard to it.
- The innermost scroll view decides: the first to see the touch start claims it.
- **Native controls:** RN's scroll view, as the responder, intercepts the touch and the native
  control under it gets a cancel. A `Switch` here fails its Native gesture when it begins in
  `never` mode, and RNGH sends the switch the cancel. Its gesture activated on touch down, so
  RNGH had already cancelled the scroll view's JS touch: the switch hides the keyboard itself
  (`yielded`). A toggle that lands before JS hears the touch is undone and not reported. A
  text input under the finger takes focus, as in RN (its responder check skips text inputs).
- **Not covered:** a third-party native control without a gesture of ours (a native slider
  from a library) still takes the tap in `never` mode.
- **`keyboardDismissMode`**: `on-drag` hides the keyboard when a drag starts scrolling. Android
  does it in JS on `onScrollBeginDrag`, as RN does; iOS's scroll view takes the prop natively.
- Keyboard tracking starts when core loads (`trackKeyboard()`, a call: under Metro's inline
  requires the keyboard module would otherwise load at its first use, after the keyboard came
  up, and `isVisible` would be false). Found on the release build; debug had loaded it earlier.

### What changed elsewhere

- `@solid-native/animated`'s `pan` and the `setResponder` path it used are removed; its demos
  use `createPanGesture`.
- `@solid-native/core` depends on `@solid-native/gestures`, which peers on
  `react-native-gesture-handler` `~3.5.1`, as a peer (like the renderer): apps (and the
  template) list `@solid-native/gestures` and RNGH themselves, and autolinking builds RNGH's
  native side. Expo Go isn't supported anyway (docs/dx.md); a development build includes RNGH
  like any native dependency.
- The test harness has a fake RNGH module (`@solid-native/gestures/testing`,
  `FakeGestureHandler`), installed for every test file. It records handlers, configs and
  relations, and emits state changes and touches through the detectors, as native would:
  `gh.press(node)`, `gh.pressIn(node)` / `gh.release(node)`, `gh.setState(tag, state, data)`,
  `gh.update`, `gh.touches`. A protocol test pins the hashes of the RNGH files this package
  mirrors (specs, states, event handler, config whitelist), so an RNGH upgrade fails it until
  someone reviews the diff.

## Spike findings

Run on the Android emulator, RNGH 3.5.1, driven by hand through its module and host
components (the spike screen, since replaced by `--es screen arbitration`):

- A pan with `dispatchesReanimatedEvents: true` and an `onGestureHandlerReanimatedStateChangeUI`
  / `...EventUI` worklet on the detector drags a box on the UI thread; the events are consumed
  there. No Reanimated involved.
- A tap with JS events (`onGestureHandlerStateChange` on the detector) counts in JS.
- A tap inside a horizontal pan inside a scroll view: a tap presses; a horizontal swipe moves the
  row and cancels the tap (`CANCELLED`); a vertical drag scrolls and cancels the tap.
- **The scroll view's Native gesture needs `disallowInterruption: true` and
  `shouldCancelWhenOutside: false`**, as RNGH's own `ScrollView` sets. Without them, a drag that
  starts on a tap or a pan inside the list only scrolls once those fail (a tap fails after its
  500 ms `maxDuration`): a slow 400 px drag scrolled 68 px instead of 400. Core's `ScrollView`
  sets both.
- A horizontal pan in a vertical list should also have `failOffsetY`, so it fails (and lets the
  list have the touch) as soon as the drag is vertical.

## Device checks

Android emulator, release build, `--es screen arbitration` (`src/ArbitrationDemo.tsx`): rows of a
`ScrollView`, each a horizontal pan holding a `Pressable` and a `Switch`.

- A tap on a row pressed it; a tap on each of two `<Text onPress>` spans inside one paragraph
  pressed that span.
- A horizontal swipe on a row moved it and logged the swipe, with no press.
- A tap on a row's switch toggled it, with no press of the row around it.
- A vertical drag starting on a row scrolled the list (632 px for a 600 px drag, with momentum),
  with neither a press nor a swipe.
- In a `Modal`, a card on a pan followed the finger and sprang back; JS heard the drop
  (`scheduleOnRN`).

The demos moved off `pan` (docs/animated.md) behave as before: swipe rows open slowly, go on a
fast swipe, and Delete removes an open row; the card inside the gestures demo's list drags
without scrolling it; the sheet snaps to half, opens on a flick, and closes on a backdrop tap;
the interactive transition card follows its drag and finishes open past 40%.

Then, after the gesture host and the responder's removal (`857a4c3`):

- **Spans on the gesture host**, release build: a tap on each of the two spans pressed that
  span; a tap on the paragraph's plain words pressed nothing.
- **Debug build with Metro**: gestures work (span, row press, row swipe on the UI thread). A
  fast refresh of `ArbitrationDemo.tsx` remounted it with the change, and spans, presses and
  swipes still worked; so did they after a full reload (`POST /reload`), the modal's pan
  included. No warnings beyond RN's deep-import notices. With the dev menu's Element Inspector
  on, a tap on a row or a span selected it and pressed nothing; the inspector's component path
  leaves out the gesture root.
- **A horizontal `ScrollView` in a vertical one** (`--es screen components`): a horizontal drag
  on the swatches scrolled them and not the page; a vertical drag starting on them scrolled the
  page; a tap picked a swatch; no drag picked one.
- **Navigation stack** (`--es screen stack`): after scrolling the inbox, a press opened a
  message; presses in the pushed screen (star, which sets the header title, and next) worked;
  Android's edge back swipe popped one screen and the Back key another; in the modal compose
  screen, the input took text and Send popped it.
- **Keyboard taps** (`--es screen textinput`, the "Taps" button switches the mode): with the
  keyboard up, `never`: a tap on a button hid the keyboard and didn't press it, and the next
  tap pressed; a drag scrolled and left the keyboard up; a tap on another input moved focus
  with the keyboard up. `handled`: a button pressed and the keyboard stayed; a tap on blank
  space hid it. `always`: the button pressed, and neither it nor blank space hid it.

Then, with `Pressable` on the gesture host, `keyboardDismissMode` and the switch in `never`
mode, release build:

- Arbitration: a row pressed; its switch toggled without pressing the row; a row swiped; the
  list scrolled; a span pressed; in the modal, the card dragged and Close (a pressable on the
  modal window's own host) closed it.
- Components: a tap gave pressIn, press, pressOut; a hold gave pressIn, longPress, pressOut; a
  swatch picked.
- Focus (Components screen, keyboard events through `adb`): a tap pressed the button once;
  Tab focused it and the next Tab moved focus to a swatch (Android's focus highlight on it),
  each reported (`focus`, `blur`); Enter picked the focused swatch; Shift+Tab focused the button
  again, and Enter and the D-pad's center each fired `onPress` once.
- Keyboard: in `never`, a tap on the switch hid the keyboard and didn't toggle it; with the
  keyboard down it toggled. With `on-drag`, a scroll hid the keyboard; with `none`, it stayed.
  In `handled`, a press kept it up, a blank tap hid it, the switch toggled.

Found on the way, both invisible to unit tests, which load the TypeScript as it is:

- **Metro's inline requires make re-exports lazy.** The package's index re-exported the root
  view module, whose top level registered the surface wrapper: requiring the index never ran
  it, and no surface had a root view (so nothing but native views recognized). The index now
  calls `installRootView()`. A detector rendering with no root view warns in dev.
- **The worklets plugin turns a worklet into a factory called at module load** with what it
  closes over, so a worklet using one declared after it gets `undefined`. The event router
  used two helpers declared below it. `test/worklets.test.ts` compiles the package's worklet
  modules with the plugin and runs them.
- The renderer requires `@solid-native/gestures` optionally, and from `packages/renderer` the
  app's packages didn't resolve (workspace links; pnpm's store would be the same).
  `withSolidNative` adds the app's node_modules to Metro's lookup paths.

## Decisions

### 1. RNGH as the only gesture system, baked into core

- **Chosen:** core's built-ins are RNGH gestures; RNGH is a required dependency.
- **Alternative: RNGH as an optional add-on**, built-ins stay on the responder. Rejected: two
  arbitrators is exactly what produces the bugs above; making the add-on optional brings them
  back the moment an app uses it.
- **Alternative: our own recognizers** (extending `pan`, which recognizes on the UI runtime from
  Fabric touch events). Rejected: we'd rebuild RNGH's orchestrator, its per-platform recognizers
  and its native-view interop (scroll views, buttons) for both platforms, and a UI-runtime
  recognizer still loses to a native scroll view's interception.
- **Cost:** coupling to RNGH's internal JS-to-native protocol (config keys, event names, the
  detector's props), which changed between 2 and 3. Mitigations: a narrow peer range (`~3.5.1`),
  a test that fails when RNGH's codegen specs differ from the ones this was written against
  (`packages/gestures/test/protocol.test.ts`), and on-device checks per RNGH upgrade.

### 2. Talk to RNGH's native layer directly, not through its React layer

- **Chosen:** our own gesture objects, detector and event handling, calling the turbo module
  and rendering RNGH's host components.
- **Alternative: run RNGH's React components** through a React-in-Solid bridge. Not possible:
  Solid Native has no React renderer.
- RNGH's React layer is ~3k lines; the part we need (config shaping, relations, the event state
  machine) is a few hundred.

### 3. UI-thread callbacks through our event listener, not Reanimated

- **Chosen:** `dispatchesReanimatedEvents: true` plus `on<Event>UI` props on the detector.
- **Alternative: add Reanimated** for its event handler registry. Rejected: a second animation
  runtime next to `@solid-native/animated` for one feature we already have.
- **Alternative: always dispatch to JS** and forward to the UI runtime. Rejected: a gesture
  would wait for the JS thread, which is what UI-thread callbacks exist to avoid.

### 4. The root view inserted by the renderer, not by apps

- **Chosen:** the renderer wraps each surface's app in the root view that
  `@solid-native/gestures` registers (loaded the same way as the dev overlay: an optional
  require when the surface starts), and `Modal` wraps its content.
- **Alternative: document `GestureHandlerRootView`.** Rejected: forgetting it (or forgetting it
  in a modal) silently breaks every gesture, which is RNGH's most common support issue.

### 5. A press is a Tap that never fails, not a LongPress that never activates

- **Chosen:** a Tap with `maxDuration` at INT32_MAX. RNGH activates and ends it when the finger
  lifts without another gesture having taken the touch: that is exactly `onPress`, so the
  press reads it from the gesture's own state (`onActivate`), and a cancel is `onFinalize`
  without it.
- **Alternative: RNGH's `StatefulPressable` approach**, a LongPress that never activates, with
  the press read from raw touch events (up = press). Rejected: whether an up is a press then
  depends on the press logic tracking cancels itself; with a Tap, RNGH's arbitration decides it.
  Both keep the touch with RNGH, so a press can't fire late.

### 6. Nested presses: a scope, not relations

- **Chosen:** each press provides a scope (context) to presses inside it; a press that begins
  makes the presses around it yield for that touch.
- **Alternative: relations** (`requireToFail` from the outer tap to every inner one). Rejected:
  the outer press would wait for the inner taps to fail before it presses in, so its pressed
  state would show late, and the relations would have to follow every mount and unmount inside.
- **Alternative: `exclusive` between parent and child.** Same delay, and composition only works
  inside one detector.

### 7. Pressable text and `Pressable` on the window's gesture host

- **Chosen:** the root view holds one intercepting detector around the app, the gesture host.
  A `<Text onPress>` (outer or span) attaches its tap to its own node as a virtual child of
  the host. RNGH finds a span's handler from the tag under the finger
  (`ReactCompoundView.reactTagForTouch`), not from where the detector is, and uses the
  detector only to send the events. A text that doesn't press costs nothing.
- **Alternative: an intercepting detector around each outer text** that has pressable spans,
  found through a context. Rejected after the bench (docs/benchmark.md, "Mount cost of
  gestures"): every text with dynamic children had to provide the context and watch for spans,
  which made a 1000-row list mount 70% slower.
- **`Pressable` attaches the same way**, to its view, which is kept out of Fabric's view
  flattening (`collapsable: false`): one host node per pressable, not two. 200 pressables
  mount in about 75–80 ms total against 100 with a detector each (docs/benchmark.md). Outside
  a gesture host (a surface rendered without the root view), it falls back to a detector.
- **Cost of one host:** the host's virtual children are one prop, sent whole on each commit
  that adds or removes one (RNGH diffs them natively by view tag). That is per commit, not per
  pressable: mounting a list of rows is one update. A screen with thousands of pressables
  would send thousands of entries on each change; not measured beyond 200.

### 8. keyboardShouldPersistTaps from touch events, not a gesture

- **Chosen:** the scroll view reads its raw touch events, which observe without claiming the
  touch, and presses ask it through a context whether to take part.
- **Alternative: a Manual gesture on the scroll view** that activates on a tap while the
  keyboard is up, cancelling the presses inside. Rejected: RNGH delivers events to children
  first, so the presses' taps would begin, and show pressed, before the outer gesture could
  stop them; and a Manual gesture never ends on its own on the finger lifting.
- **Alternative: blocking every press** with a relation from the scroll view's gesture.
  Rejected: relations are fixed when handlers attach, and the keyboard comes and goes.

## Status

| Step | State |
|---|---|
| Plan (this page) | done |
| Spike: RNGH in the example app, a UI-thread pan and a JS tap through raw host components | done, Android (then removed) |
| `@solid-native/gestures`: gestures, relations, composition, detector, root view, testing fake, protocol test | done |
| Core: Pressable, ScrollView, Text onPress, Modal, Switch on gestures | done |
| Remove `pan`; move demos | done |
| Device checks: press in a horizontal pan in a ScrollView, Text onPress spans, a gesture in a Modal | done, Android |
| Mount cost (docs/benchmark.md), pressable text on the gesture host, the responder removed | done |
| `keyboardShouldPersistTaps`, the switch in `never` mode, `keyboardDismissMode` | done, Android |
| `Pressable` on the gesture host (no detector node) | done, Android |
| `Pressable` focus (`focusable`, `onFocus`, `onBlur`, keyboard press) | done, Android |
| `Pressable`'s `android_ripple`, hover | not started |
| Device checks: debug build, fast refresh and reload, nested horizontal scroll, navigation stack and back swipe, keyboard taps | done, Android |
| Template and docs | done |
