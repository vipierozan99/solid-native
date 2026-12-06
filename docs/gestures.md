# Gestures

Solid Native has one gesture system: [react-native-gesture-handler] (RNGH) 3.5, driven from
Solid through `@solid-native/gestures`. Every built-in interactive component (`Pressable`,
`ScrollView`, `<Text onPress>`, `Switch`) is a gesture in that system, so they all arbitrate
with each other, and with your gestures, in one place: natively.

This page is the plan and the design record. Sections marked *(plan)* describe work in
progress; the status table at the end says what's done.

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
and every responder user in this repo is ours (`Pressable` through `Pressability`, `Switch`,
`Modal`, and `@solid-native/animated`'s `pan`). So the conflict can be designed out instead of
managed.

## Design rules

1. **Every interactive built-in is an RNGH gesture.** `Pressable` is a gesture-driven press
   state machine; `ScrollView` always has a Native gesture; `<Text onPress>` uses RNGH 3's
   virtual detectors for nested spans; `Switch` has a Native gesture. There's no "RN version"
   of a component to mix in by mistake.
2. **Built-ins' gestures can be named.** `ScrollView` takes `gesture` (a Native gesture you
   create) so your pan can be `simultaneousWith` it or `requireToFail` it; `Pressable` takes
   `simultaneousWith` / `requireToFail` / `block`.
3. **Defaults that can't fire late.** A press inside a scroll view or a pan is cancelled the
   moment the outer gesture activates; `onPress` only fires on release when nothing else has
   claimed the touch.
4. **The root view is built in.** The renderer wraps every surface in RNGH's root view, and
   `Modal` wraps its window's content. Apps never write `GestureHandlerRootView`.
5. **No responder in the built-ins.** The renderer keeps its port of RN's responder (it's
   small, and `onStartShouldSetResponder` on a `View` still works as an escape hatch), but no
   built-in uses it. Raw `onTouchStart/Move/End` stay: they observe and can't claim a touch, so
   they can't conflict (the element inspector uses them).
6. **Our API, RNGH's engine.** Apps import `@solid-native/gestures`, never RNGH's JS. If RNGH's
   protocol changes, or something better comes along, only the package's internals change.

What design can't remove: third-party native views with their own touch handling (maps,
WebView) can be wrapped in a Native gesture so relations work, but an Android view that
ignores `requestDisallowInterceptTouchEvent` still misbehaves; system gestures (iOS edge
swipe, Android predictive back) are only partly coordinated; two scroll views on the same
axis need an explicit relation, because that ambiguity is real.

## How it works

RNGH 3 has three layers. We keep its native layer and replace its React layer:

| Layer | RNGH 3 | Solid Native |
|---|---|---|
| Recognizers, orchestrator, root view, detector view | Kotlin / Obj-C | RNGH's, unchanged |
| Detector shadow node (lays the detector out as its children's bounding box) | shared C++ | RNGH's, unchanged |
| Turbo module protocol (`RNGestureHandlerModule`) | codegen spec | called directly |
| Gesture objects, config, relations, event → callback state machine | React hooks | Solid primitives (`createPanGesture`, ...) |
| `GestureDetector`, root view, `Pressable`, `ScrollView` wrapper | React components | Solid components |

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

### Built-ins on top *(plan)*

- **Pressable**: a LongPress gesture that never activates on its own (`minDuration` and
  `maxDistance` at INT32_MAX), as RNGH's `StatefulPressable` does: its touch events drive a
  press state machine (press in after `unstable_pressDelay`, press out when the finger leaves
  the retention rect and back in when it returns, long press after `delayLongPress`). If any
  other gesture activates (a scroll, a swipe), RNGH cancels it, and the press ends without
  `onPress`. The touch stays with RNGH's recognizers, so a press can't fire after a pan has
  taken over.
- **ScrollView**: its scroll view is the only child of a detector holding a Native gesture
  (yours, through `gesture`, or its own). RNGH's Native handler is what makes a native scroll
  view a gesture other gestures can relate to.
- **Text onPress**: an intercepting detector on the outer text, and a virtual child
  (`virtualChildren: [{viewTag, handlerTags}]`) per nested span that has a handler; RNGH hit
  tests the spans natively. A Text with `onPress` and no nested pressable spans gets a plain
  detector.
- **Modal**: the content view is RNGH's root view on Android.
- **Switch**: a Native gesture with `disallowInterruption`, replacing its responder props.

### What changes elsewhere *(plan)*

- `@solid-native/animated`'s `pan` and the `setResponder` path it used are removed; its demos
  move to `createPanGesture`.
- `@solid-native/core` depends on `@solid-native/gestures`, which peers on
  `react-native-gesture-handler` `~3.5.1`. Apps (and the template) add RNGH; Expo Go ships it.
- The test harness gets a fake RNGH module (`@solid-native/gestures/testing`): it records
  handlers, configs and relations, and emits state changes and touches through the detector,
  as native would.

## Spike findings

Run on the Android emulator (`--es screen rngh`), RNGH 3.5.1, driven by hand:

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

## Status

| Step | State |
|---|---|
| Plan (this page) | done |
| Spike: RNGH in the example app, a UI-thread pan and a JS tap through raw host components (`apps/example/src/RnghSpike.tsx`) | done, Android |
| `@solid-native/gestures`: gestures, relations, composition, detector, root view, testing fake, protocol test | |
| Core: Pressable, ScrollView, Text onPress, Modal, Switch on gestures | |
| Remove `pan`; move demos | |
| Device checks: press in a horizontal pan in a ScrollView, Text onPress spans, a gesture in a Modal | |
| Template and docs | |
