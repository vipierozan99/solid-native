# Gestures

Solid Native has one gesture system: [react-native-gesture-handler] (RNGH) 3.5, driven from
Solid through `@vipierozan99/solid-native-gestures`. Every built-in interactive component (`Pressable`,
`ScrollView`, `<Text onPress>`, `Switch`) is a gesture in that system, so they all arbitrate
with each other, and with your gestures, in one place: natively.

This page covers the API, how it differs from React Native with RNGH and Reanimated, how it's
built, and the decisions behind it. Built and checked on Android; iOS isn't built.

[react-native-gesture-handler]: https://docs.swmansion.com/react-native-gesture-handler/

## The model

React Native has two touch arbitrators, the JS responder (`Pressable`, `Touchable*`,
`<Text onPress>`, PanResponder) and native views' own interception, and RNGH adds a third. They
only meet when an RNGH handler activates and cancels the responder, which is where the familiar
bugs come from: a `Pressable` inside a pan shows pressed or fires before it's cancelled, and
relations can't name a responder component or a plain `ScrollView`.

Here there is one arbitrator:

- **Every interactive built-in is an RNGH gesture.** `Pressable` is a tap, `ScrollView` and
  `Switch` have Native gestures, pressable text is a tap on the text. There's no responder
  version of a component to mix in by mistake.
- **Built-ins can be named in relations.** `ScrollView` takes `gesture`, so your pan can be
  `simultaneousWith` it or `requireToFail` it; `Pressable` takes `simultaneousWith`,
  `requireToFail` and `block`.
- **A press can't fire late.** It's cancelled the moment an outer gesture (a scroll, a swipe)
  activates, and `onPress` fires on release only if nothing else claimed the touch.
- **No responder.** `PanResponder` and the `onResponder*` props do nothing. `onTouchStart/Move/End`
  still work, observe-only.
- **The root view is built in.** Every surface and every `Modal` has RNGH's root view; apps never
  write `GestureHandlerRootView`.
- **Our API, RNGH's engine.** Apps import `@vipierozan99/solid-native-gestures`, never RNGH's JS.

What this can't fix: a third-party native view with its own touch handling (a map, a WebView)
can be wrapped in a Native gesture so relations work, but an Android view that ignores
`requestDisallowInterceptTouchEvent` still misbehaves; system gestures (Android predictive back,
iOS edge swipe) are only partly coordinated; and two scroll views on the same axis need an
explicit relation.

## The API

```tsx
import { createPanGesture, createTapGesture, exclusive, GestureDetector } from "@vipierozan99/solid-native-gestures";

const x = createUIValue(0);
const pan = createPanGesture({
  activeOffsetX: [-10, 10],
  failOffsetY: [-10, 10], // in a vertical list: let the list have vertical drags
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
  and Manual. Config names, callbacks (`onBegin`, `onActivate`, `onUpdate`, `onDeactivate`,
  `onFinalize`), states and event payloads are RNGH 3's, so its docs apply. A gesture lives as
  long as the owner that created it.
- Config is reactive: a getter or a `props` read that changes sends the new config. Callbacks are
  read when an event arrives.
- Relations: `simultaneousWith`, `requireToFail`, `block` take gestures or arrays. Composition:
  `simultaneous(...)`, `exclusive(...)`, `competing(...)`.
- `GestureDetector` takes one gesture (single or composed) and one child.
- Pressable spans inside a `<Text>`: `InterceptingGestureDetector` around the text, a
  `VirtualGestureDetector` per span. RNGH hit-tests the spans natively.
- `GestureStateManager.activate/fail/deactivate(handlerTag)` for manual activation.
- To relate a gesture to a scroll view, pass it one: `<ScrollView gesture={scroll}>` with
  `const scroll = createScrollGesture()` from core.

### Gotchas

- **A gesture's callbacks are all worklets or all JS.** Marked `"worklet"`, they run on the UI
  thread; mixing throws. From a worklet callback, call JS with `scheduleOnRN` from
  `react-native-worklets`. Gesture callbacks aren't made worklets for you (docs/animated.md,
  "API").
- **A horizontal pan in a vertical list needs `failOffsetY`**, so it fails, and the list gets the
  touch, as soon as the drag is vertical.
- **`keyboardShouldPersistTaps="never"`** (the default) blocks presses and switches inside, but
  not a third-party native control that has no gesture of ours ("Keyboard taps").
- **A switch keeps its drag**: its gesture activates on touch down and can't be interrupted, so a
  swipe around it doesn't steal it.

## Compared with React Native, RNGH and Reanimated

For porting an RN app with RNGH and Reanimated. Animation values: docs/animated.md, "Compared
with Reanimated".

| In RN + RNGH + Reanimated | In Solid Native |
|---|---|
| `<GestureHandlerRootView>` at the root and in each `Modal` | Nothing |
| `usePanGesture({...})` or `Gesture.Pan().onUpdate(...)` | `createPanGesture({...})`; no builder |
| `Gesture.Simultaneous` / `Exclusive` / `Race` | `simultaneous`, `exclusive`, `competing` |
| Callbacks become worklets when Reanimated is installed | Only callbacks marked `"worklet"`, and all or none |
| `runOnJS(fn)(...)` | `scheduleOnRN(fn, ...)` |
| Shared values in gesture config | Plain values or getters |
| `Touchable*`, RNGH's `RectButton`, `BorderlessButton`, `Pressable` | Core's `Pressable`, already a gesture |
| RNGH's `ScrollView` / `FlatList`, `simultaneousHandlers={ref}`, `waitFor={ref}` | Core's `ScrollView` and `List`, already gestures; relations take gestures |
| RNGH's `Swipeable`, `DrawerLayout` | Build a swipe from `createPanGesture` (the `swipe` demo); `@vipierozan99/solid-native-navigation/drawer`; `@vipierozan99/solid-native-bottom-sheet` |
| `PanResponder`, `onResponder*` | Not supported: use a gesture |
| RNGH's jest utilities | `fireEvent.press`, `fireEvent.pan` from `@vipierozan99/solid-native-testing` (docs/testing.md) |

Behaves as in RN: nested presses (the innermost presses), pressable text hit-tested per span,
`Pressable` focus (focusable by default; Enter or the D-pad center fires `onPress`, as TalkBack's
double tap does; a touch neither focuses nor clicks), `keyboardShouldPersistTaps` and
`keyboardDismissMode`. RNGH's native recognizers, orchestrator and views are unchanged. The
package pins RNGH `~3.5.1`.

## How it works

RNGH 3 has three layers; we keep its native layer and replace its React layer:

| Layer | Solid Native |
|---|---|
| Recognizers, orchestrator, root and detector views (Kotlin/Obj-C), detector shadow node (C++) | RNGH's, unchanged |
| Turbo module protocol (`RNGestureHandlerModule`) | Called directly |
| Gesture objects, config, relations, event → callback state machine | Solid primitives (`createPanGesture`, ...) |
| `GestureDetector`, root view, `Pressable`, `ScrollView` | Solid components |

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

A `Modal` has the same wrapper inside its window. DevTools' tree and `FakeFabric.root()` leave the
wrapper out (`FakeFabric.surface()` has it).

**The protocol** (RNGH 3.5.1). The turbo module's calls (`createGestureHandler`,
`setGestureHandlerConfig`, `configureRelations`, `dropGestureHandler`, ...) are queued natively;
like RNGH's JS, we batch a task's calls and `flushOperations()` once in a microtask. The
`RNGestureHandlerDetector` host component takes `handlerTags`, `moduleId` and `virtualChildren:
[{handlerTags, viewTag}]`; native attaches the handlers when it gets the tags, and a Native
gesture attaches to the detector's only child. Events go to the detector view.

**UI-thread callbacks.** RNGH runs worklet callbacks through Reanimated's event handlers. Here, a
gesture whose callbacks are worklets sets `dispatchesReanimatedEvents: true`, and its detector
gets `onGestureHandlerReanimatedEventUI` (and the state-change and touch variants): core's
UI-thread event listener runs the same event → callback state machine on the UI runtime, and the
events never reach JS.

### Built-ins on top

- **Pressable** (`packages/core/src/press.ts`): a Tap that never fails on its own (`maxDuration`
  at INT32_MAX, `shouldCancelWhenOutside: false`). Its begin and touch events drive RN's press
  state machine: press in after `unstable_pressDelay`, out and back in across the retention rect,
  long press after `delayLongPress`, a 130 ms minimum pressed state. The tap recognizing on
  release is `onPress`; any other gesture activating cancels it. It attaches to the pressable's
  own view, as a virtual child of the gesture host (decision 7).
- **Nested presses**: RNGH begins every tap under the finger, so each press provides a scope to
  the presses inside it, and one that begins makes the ones around it yield for that touch.
- **ScrollView**: the only child of a detector with a Native gesture (yours or
  `createScrollGesture()`), with `disallowInterruption: true` and `shouldCancelWhenOutside: false`,
  as RNGH's own sets. Without them, a drag that starts on a tap or pan inside scrolls only once
  those fail. With a `RefreshControl` on Android, the refresh layout gets a Native gesture of its
  own that blocks the scroll's, as RNGH's `RefreshControl` does.
- **Text onPress**: the text's tap, outer text or span, is a virtual child of the gesture host.
  RNGH finds it by the tag under the finger. A text that doesn't press costs nothing.
- **Switch**: a Native gesture that activates on touch (`shouldActivateOnStart`,
  `disallowInterruption`).
- **Every surface**, the dev overlay included, renders in a root view and its gesture host
  (decision 4). The package's index calls `installRootView()`; a detector rendering with no root
  view warns in dev.

### Keyboard taps

RN's `ScrollView` claims the responder for a tap while the keyboard is up, and
`keyboardShouldPersistTaps` decides what the tap does. With no responder, the scroll view watches
its raw touch events instead (`keyboard-taps.ts`) and tells the presses inside through a context:

- A tap is a touch that starts with an input focused and the keyboard up, not on a text input,
  and ends within 10 px without a cancel. The innermost scroll view decides.
- `never` (default): a press inside fails its tap when it begins, and the tap hides the keyboard.
  `handled`: a press keeps the keyboard up. `always`: the scroll view does nothing.
- A `Switch` in `never` mode fails its gesture and hides the keyboard itself; a toggle that lands
  before JS hears the touch is undone and not reported. A text input under the finger takes focus, as in RN.
- The decision waits a turn (`setTimeout(0)`) for the gesture events of the same touch; a tap
  that moved focus to another input leaves the keyboard up.
- `keyboardDismissMode="on-drag"` hides the keyboard when a drag starts scrolling (in JS on
  Android, as RN does).
- Core starts tracking the keyboard when it loads (`trackKeyboard()`), so `isVisible` is right
  under Metro's inline requires.

### Packaging and tests

- Core peers on `@vipierozan99/solid-native-gestures`, which peers on
  `react-native-gesture-handler` `~3.5.1`: apps list both, and autolinking builds RNGH's native
  side. Expo Go isn't supported (docs/dx.md, "Expo"); a development build includes RNGH.
- The renderer requires the package optionally; `withSolidNative` adds the app's `node_modules`
  to Metro's lookup paths so that require resolves.
- The worklets plugin turns a worklet into a factory called at module load, so a worklet that
  uses another must be declared after it. `test/worklets.test.ts` runs the package's worklet
  modules through the plugin.
- `FakeGestureHandler` (`@vipierozan99/solid-native-gestures/testing`, `render()`'s `gestures` in
  `@vipierozan99/solid-native-testing`) records handlers, configs and relations and emits state
  changes and touches as native would: `gh.press(node)`, `gh.pressIn`/`gh.release`,
  `gh.setState(tag, state, data)`. A protocol test pins the hashes of the RNGH files this package
  mirrors, so an RNGH upgrade fails it until someone reviews the diff.
- On device: the example's `arbitration` screen (pans holding a `Pressable` and a `Switch` in a
  `ScrollView`, pressable spans, a `Modal` with a draggable card), `components`, `textinput` (the
  keyboard-tap modes), and the gesture demos in docs/animated.md, "Demos".

## Decisions

### 1. RNGH as the only gesture system, baked into core

RNGH is a required dependency and every built-in is an RNGH gesture. An optional add-on over a
responder would bring back two arbitrators the moment an app used it. Our own recognizers would
mean rebuilding RNGH's orchestrator and native-view interop for both platforms, and would still
lose to a native scroll view's interception. Cost: coupling to RNGH's internal protocol, which
changed between 2 and 3; mitigated by the `~3.5.1` range, the protocol test and on-device checks
per upgrade.

### 2. Talk to RNGH's native layer directly

There's no React renderer to run RNGH's React layer, and the part needed (config shaping,
relations, the event state machine) is a few hundred lines of its ~3k.

### 3. UI-thread callbacks through our event listener, not Reanimated

Adding Reanimated would bring a second animation runtime for one feature core already has.
Dispatching to JS and forwarding would make gestures wait for the JS thread.

### 4. The renderer inserts the root view, not apps

Forgetting `GestureHandlerRootView`, or forgetting it in a modal, silently breaks every gesture:
RNGH's most common support issue. The renderer loads the root view with an optional require when
a surface starts, as it does the dev overlay.

### 5. A press is a Tap that never fails

RNGH activates and ends such a tap when the finger lifts with no other gesture having taken the
touch, which is exactly `onPress`, so RNGH's arbitration decides it. The alternative, a LongPress
that never activates with the press read from raw touch events, leaves cancels to the press logic.

### 6. Nested presses: a scope, not relations

`requireToFail` from the outer tap to every inner one would delay the outer press's pressed state
until the inner taps fail, and the relations would have to follow every mount inside. `exclusive`
has the same delay and only works inside one detector.

### 7. Pressable text and `Pressable` on the window's gesture host

The root view holds one intercepting detector around the app. A `<Text onPress>` or a
`Pressable` attaches its tap to its own node as a virtual child, and RNGH finds the handler from
the tag under the finger; the detector only delivers events. A detector per pressable text would
make every text with dynamic children provide a context and watch for spans: a 1000-row list
mounts 70% slower (docs/benchmark.md, "What keeps the renderer fast"). A `Pressable`'s view
is kept out of view flattening (`collapsable: false`), so it's one host node, not two: 200
pressables mount in about 75–80 ms against 100 with a detector each. Outside a gesture host it
falls back to a detector. The host's virtual children are one prop, sent whole on each commit
that adds or removes one: per commit, not per pressable. Not measured beyond 200 pressables.

### 8. keyboardShouldPersistTaps from touch events, not a gesture

A Manual gesture on the scroll view would act too late: RNGH delivers events to children first,
so the presses would show pressed before it could stop them, and a Manual gesture doesn't end on
its own when the finger lifts. A relation blocking every press can't follow the keyboard, since
relations are fixed when handlers attach.

## Not done

- `Pressable`'s `android_ripple` and hover (`onHoverIn`, `onHoverOut`). RNGH's Hover gesture is
  the likely route: RN's own hover on Android needs pointer events, which are off by default.

## iOS

Never built. RNGH's iOS side attaches its root recognizer to the RN surface by itself, so the
root view wrapper is Android only.
