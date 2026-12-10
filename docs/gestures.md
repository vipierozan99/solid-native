# Gestures

Solid Native has one gesture system: [react-native-gesture-handler] (RNGH) 3.5, driven from
Solid through `@vipierozan99/solid-native-gestures`. Every built-in interactive component (`Pressable`,
`ScrollView`, `<Text onPress>`, `Switch`) is a gesture in that system, so they all arbitrate
with each other, and with your gestures, in one place: natively.

This page covers the API, how it differs from React Native with RNGH and Reanimated, how it's
built, and the decisions behind it. Built and checked on Android; iOS isn't built.

[react-native-gesture-handler]: https://docs.swmansion.com/react-native-gesture-handler/

## Why one system

React Native has two touch arbitrators, the JS responder (`Pressable`, `Touchable*`,
`<Text onPress>`, PanResponder) and the native views' own interception, and RNGH adds a third.
They meet in one place only: an RNGH handler that activates cancels the JS responder. The rest
is where the familiar bugs come from: a responder `Pressable` inside an RNGH pan shows pressed,
or fires, before RNGH cancels it; RNGH relations can't name a responder component or a plain
`ScrollView`; a `Modal` without its own root view ignores gestures (Android).

Solid Native runs no React components, so no third-party JS brings its own responder code.
Every built-in is an RNGH gesture and there is no responder, so the conflict can't arise.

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
5. **No responder.** Nothing can claim a touch outside RNGH's arbitration. Raw
   `onTouchStart/Move/End` stay: they observe and can't claim a touch, so they can't conflict
   (the element inspector and `keyboardShouldPersistTaps` use them).
6. **Our API, RNGH's engine.** Apps import `@vipierozan99/solid-native-gestures`, never RNGH's JS. If RNGH's
   protocol changes, or something better comes along, only the package's internals change.

What design can't remove: third-party native views with their own touch handling (maps,
WebView) can be wrapped in a Native gesture so relations work, but an Android view that
ignores `requestDisallowInterceptTouchEvent` still misbehaves; system gestures (iOS edge
swipe, Android predictive back) are only partly coordinated; two scroll views on the same
axis need an explicit relation, because that ambiguity is real.

## The API

```tsx
import { createPanGesture, createTapGesture, exclusive, GestureDetector } from "@vipierozan99/solid-native-gestures";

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
- A gesture's callbacks are either all worklets (marked `"worklet"`, run on the UI thread) or
  all plain functions (JS); mixing them throws. From a worklet callback, call JS with
  `scheduleOnRN`.
- Relations: `simultaneousWith`, `requireToFail`, `block` take gestures (or arrays).
  Composition: `simultaneous(...)`, `exclusive(...)`, `competing(...)`, as RNGH's
  `useSimultaneousGestures` and friends.
- `GestureDetector` takes one gesture (single or composed) and one child.
- `InterceptingGestureDetector` around a `<Text>` hosts the gestures of the
  `VirtualGestureDetector`s on its nested spans; RNGH hit-tests the spans natively.
- `GestureStateManager.activate/fail/deactivate(handlerTag)` for manual activation.
- A horizontal pan in a vertical list should also have `failOffsetY`, so it fails (and lets the
  list have the touch) as soon as the drag is vertical.

## Compared with React Native, RNGH and Reanimated

For someone coming from an RN app with RNGH and Reanimated. Animation values (shared values,
animated styles) are compared in docs/animated.md, "Compared with Reanimated".

### What you write

| In RN + RNGH + Reanimated | In Solid Native |
|---|---|
| `<GestureHandlerRootView>` at the app root, and again inside each `Modal` (Android) | Nothing: every surface and every `Modal` has one |
| RNGH 3 hooks (`usePanGesture({...})`) or RNGH 2's builder (`Gesture.Pan().onUpdate(...)`) | `createPanGesture({...})`, RNGH 3's config names and callbacks (`onBegin`, `onActivate`, `onUpdate`, `onDeactivate`, `onFinalize`); no builder |
| `Gesture.Simultaneous`, `Gesture.Exclusive`, `Gesture.Race` / RNGH 3's composition hooks | `simultaneous(...)`, `exclusive(...)`, `competing(...)` |
| `GestureDetector` from RNGH | `GestureDetector` from `@vipierozan99/solid-native-gestures` (one gesture, one native child) |
| Callbacks become worklets when Reanimated is installed | A callback runs on the UI thread only if it's marked `"worklet"`; all of a gesture's callbacks are worklets, or none (mixing throws) |
| `runOnJS(fn)(...)` / `scheduleOnRN` | `scheduleOnRN(fn, ...)` from `react-native-worklets` |
| Shared values in gesture config | Plain values or getters; a getter that changes sends the new config |
| RN `Pressable`, `Touchable*`, RNGH's `Pressable`, `RectButton`, `BorderlessButton` | `Pressable` (core), which is already a gesture. No `Touchable*`, no RNGH buttons |
| RNGH's `ScrollView` / `FlatList` (to relate a gesture to scrolling) | Core's `ScrollView` and `List`: already gestures. Pass `gesture={createScrollGesture()}` to name it in a relation |
| `simultaneousHandlers={ref}` / `waitFor={ref}` on RNGH components | `simultaneousWith`, `requireToFail`, `block` on gestures and on `Pressable`, taking gestures |
| RNGH's `Swipeable`, `DrawerLayout` | `Swipeable`: build it from `createPanGesture` (the swipe-row demo). A drawer: `@vipierozan99/solid-native-navigation/drawer`; a sheet: `@vipierozan99/solid-native-bottom-sheet` (docs/bottom-sheet.md), both on `createPanGesture` |
| `PanResponder`, `onStartShouldSetResponder` and the other `onResponder*` props | Not supported: there's no responder. The props do nothing. Use a gesture |
| `onTouchStart` / `Move` / `End` / `Cancel` | The same, observe-only. They can't claim a touch; a gesture activating cancels them |
| `Pressable`'s `focusable`, `onFocus`, `onBlur` | The same: focusable by default, Enter or the D-pad presses the focused one |
| `keyboardShouldPersistTaps`, `keyboardDismissMode` | The same props and modes |
| RNGH's jest utilities (`fireGestureHandler`) | `fireEvent.press(el)` and `fireEvent.pan(el, { x, y })` from `@vipierozan99/solid-native-testing` (docs/testing.md); below that, `render()`'s `gestures`, the `FakeGestureHandler` from `@vipierozan99/solid-native-gestures/testing` |

### How it behaves differently

- **One arbitration.** Every press, scroll view, switch and text link is an RNGH handler, so
  relations name any of them, and a press ends without `onPress` the moment anything else
  activates.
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
- **No Reanimated.** Worklet callbacks run on the UI thread through core's UI-thread event
  listener (`on<Event>UI`), not Reanimated's event handlers. Reanimated isn't installed, and
  its hooks don't exist here.
- **Focus is RN's.** A `Pressable` is `focusable` by default, and `onFocus` / `onBlur` report
  keyboard, D-pad and TV focus. On Android a focusable view is clickable, so Enter or the
  D-pad's center on the focused one fires `onPress` (only `onPress`, as in RN: no press in or
  out), through the same click path as TalkBack's double tap. A touch doesn't focus it, and
  doesn't click: RN's views take touches without Android's click handling, so a tap presses
  once, through the tap gesture.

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
the wrapper out (`FakeFabric.surface()` has it).

### The protocol (RNGH 3.5.1)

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

RNGH runs worklet callbacks on the UI thread through Reanimated's event handlers. Core already
listens to any Fabric event on the UI runtime (`on<Event>UI` props), synchronously, on the
thread that dispatches it. A gesture whose callbacks are worklets sets
`dispatchesReanimatedEvents: true`, and its detector gets `onGestureHandlerReanimatedEventUI`
(and the state-change and touch variants): one worklet that runs the same event → callback
state machine as the JS path, on the UI runtime. The events are consumed there and never
reach JS.

### Built-ins on top

- **Pressable** (`createPress` in `packages/core/src/press.ts`): a Tap gesture that never fails
  on its own (`maxDuration` at INT32_MAX, `shouldCancelWhenOutside: false`). Its begin and
  touch events drive RN's press state machine: press in after `unstable_pressDelay`, press out
  when the finger leaves the retention rect and back in when it returns, long press after
  `delayLongPress`, a 130 ms minimum pressed state. The tap recognizing on release is
  `onPress`. If any other gesture activates (a scroll, a swipe, a switch), RNGH cancels the
  tap and the press ends without `onPress`. `simultaneousWith`, `requireToFail` and `block`
  props relate it to your gestures. The tap is on the pressable's view, a virtual child of the
  window's gesture host (decision 7).
- **Nested presses**: RNGH begins every tap under the finger, so a pressable inside another
  would press both. Each press provides a scope to the presses inside it; one that begins makes
  the ones around it yield for that touch, whichever began first.
- **ScrollView**: the scroll view is the only child of a detector with a Native gesture (yours,
  through `gesture`, or `createScrollGesture()`), with `disallowInterruption: true` and
  `shouldCancelWhenOutside: false`, as RNGH's own `ScrollView` sets. Without them, a drag that
  starts on a tap or a pan inside the list scrolls only once those fail (a tap fails after its
  500 ms `maxDuration`). On Android with a `RefreshControl`, the detector's child is the
  refresh layout, and RNGH attaches the gesture to the scroll view in it; the refresh layout
  gets a Native gesture of its own, as a virtual child, which blocks the scroll's, as RNGH's
  `RefreshControl` does (RNGH fails it once the list scrolls).
- **Text onPress**: the text's tap, outer text or nested span, is a virtual child
  (`virtualChildren: [{viewTag, handlerTags}]`) of the window's gesture host, an intercepting
  detector the root view holds around the app (`attachVirtualGesture`). RNGH hit-tests spans
  by the tag under the finger, wherever the detector is (decision 7). A text that doesn't
  press is its node and nothing else.
- **Modal**: its content is in a root view of its own (a separate native window).
- **Switch**: a Native gesture that activates on touch (`shouldActivateOnStart`,
  `disallowInterruption`), so a scroll or swipe around doesn't take its drag.
- **Every surface** renders in a root view and its gesture host, the dev overlay included
  (decision 4). The package's index calls `installRootView()` (Metro's inline requires would
  never run a re-exported module's top level); a detector rendering with no root view warns
  in dev.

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
  up, and `isVisible` would be false).

### Packaging and tests

- `@vipierozan99/solid-native-core` depends on `@vipierozan99/solid-native-gestures` as a peer (like the renderer), and
  that peers on `react-native-gesture-handler` `~3.5.1`: apps (and the template) list both, and
  autolinking builds RNGH's native side. Expo Go isn't supported (docs/dx.md, "Expo"); a
  development build includes RNGH like any native dependency.
- The renderer requires `@vipierozan99/solid-native-gestures` optionally; `withSolidNative`
  adds the app's node_modules to Metro's lookup paths so that require resolves from
  `packages/renderer`.
- The worklets plugin turns a worklet into a factory called at module load with what it closes
  over, so a worklet that uses another must be declared after it. `test/worklets.test.ts`
  compiles the package's worklet modules with the plugin and runs them.
- The test harness has a fake RNGH module (`@vipierozan99/solid-native-gestures/testing`,
  `FakeGestureHandler`), installed for every test file; apps get it through
  `@vipierozan99/solid-native-testing` (docs/testing.md), whose `render()` returns it as `gestures`. It records handlers, configs and
  relations, and emits state changes and touches through the detectors, as native would:
  `gh.press(node)`, `gh.pressIn(node)` / `gh.release(node)`, `gh.setState(tag, state, data)`,
  `gh.update`, `gh.touches`. A protocol test pins the hashes of the RNGH files this package
  mirrors (specs, states, event handler, config whitelist), so an RNGH upgrade fails it until
  someone reviews the diff.
- On device: the example's `arbitration` screen (`src/ArbitrationDemo.tsx`: rows of a
  `ScrollView`, each a horizontal pan holding a `Pressable` and a `Switch`, pressable text
  spans, and a `Modal` with a draggable card), `components` (presses, nested scroll views,
  focus), `textinput` (the keyboard-tap modes), and the gesture demos in docs/animated.md,
  "Demos".

## Decisions

### 1. RNGH as the only gesture system, baked into core

- **Chosen:** core's built-ins are RNGH gestures; RNGH is a required dependency.
- **Alternative: RNGH as an optional add-on**, built-ins on a responder. Rejected: two
  arbitrators is exactly what produces the bugs above; making the add-on optional brings them
  back the moment an app uses it.
- **Alternative: our own recognizers**, on the UI runtime from Fabric touch events. Rejected:
  we'd rebuild RNGH's orchestrator, its per-platform recognizers and its native-view interop
  (scroll views, buttons) for both platforms, and a UI-runtime recognizer still loses to a
  native scroll view's interception.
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
  runtime next to `@vipierozan99/solid-native-animated` for one feature we already have.
- **Alternative: always dispatch to JS** and forward to the UI runtime. Rejected: a gesture
  would wait for the JS thread, which is what UI-thread callbacks exist to avoid.

### 4. The root view inserted by the renderer, not by apps

- **Chosen:** the renderer wraps each surface's app in the root view that
  `@vipierozan99/solid-native-gestures` registers (loaded the same way as the dev overlay: an optional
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
  found through a context. Rejected (docs/benchmark.md, "Decisions the renderer benchmark
  drove"): every text with dynamic children would have to provide the context and watch for
  spans, which makes a 1000-row list mount 70% slower.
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

## Not done

- `Pressable`'s `android_ripple` and hover (`onHoverIn`, `onHoverOut`). For hover, RNGH's Hover
  gesture is the likely route: RN's own hover on Android needs pointer events, which are off by
  default (`ReactFeatureFlags.dispatchPointerEvents`).

## iOS

Never built. RNGH's iOS side attaches its root recognizer to the RN surface by itself, so the
root view wrapper is Android only.
