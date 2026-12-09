# @vipierozan99/solid-native-animated: values on the UI thread

UI values live on the UI thread, update every frame without JS, and drive view props. JS hands
values over with `toUI`; they reach the screen in the same frame as the JS changes made alongside
them. Design: docs/architecture.md §6. Built and checked on Android; iOS isn't built.

Layout, entering/exiting and shared transitions (`layout`, `entering`, `exiting`,
`sharedTransitionTag`) are built on this package: docs/transitions.md.

```tsx
import { createUIMemo, createUIValue, toUI } from "@vipierozan99/solid-native-animated";

const scroll = createUIValue(0); // set from the UI thread, e.g. a scroll or gesture worklet
const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
const height = createUIMemo(() => {
  "worklet";
  return compact() ? 56 : Math.max(56, 140 - scroll());
});

<View style={{ height, opacity: scroll, transform: [{ translateX: scroll }] }} />;
```

## API

- `createUIValue(initial)`: a value on the UI thread. Inside worklets, `x()` reads it
  (tracked) and `x.set(v)` sets it; what depends on it updates this frame. From JS, `x.set(v)`
  sets it with the next commit. JS can't read it.
- `createUIMemo(worklet)`: a derivation on the UI thread, with Solid-style dynamic tracking:
  it depends on what it read last time. Read-only.
- `createUIEffect(worklet)`: runs on the UI thread now and whenever the UI values it read
  change, in the same frame as the animation step or event that changed them. For side effects
  that aren't props: @vipierozan99/solid-native-skia hands its canvases' animated values to native with it.
  Stops with its owner, or when the function it returns is called.
- `runOnUISync(worklet, ...args)`: runs a worklet on the UI thread now and returns its result,
  with UI values at their current values; JS waits. For occasional work (@vipierozan99/solid-native-skia
  reads a canvas's animated values with it when it records the drawing), never per frame.
- `readOnUI(source)`: a UI value's or memo's current value, read from JS (Reanimated's
  `sv.value` on the JS thread). It's `runOnUISync` with a worklet that reads `source`, so JS
  waits the same way. Untracked; for a value JS reacts to, `toJS`. A `set` from JS reaches the
  UI thread with its task's commit, so a read in the same task still gets the value from before.
- `toUI(fn)`: a JS expression mirrored to the UI thread. Each change arrives with the commit of
  the task that made it.
- **Style values.** A style key whose value holds UI values (`opacity: x`,
  `transform: [{ translateX: x }, { scale: 2 }]`) is driven from the UI thread and never sent in
  the JS commit. They're committed to the shadow tree from the UI thread, a commit per flush.
- `toJS(source, initial?)`: a UI value or memo as a JS signal (`initial` until the first value
  arrives). Values come back through a JS task (worklets' `scheduleOnRN`), at most one per UI
  flush, and only when they change: derive something coarse on the UI thread first (a
  rounded number, a boolean) rather than mirroring a value that moves every frame.
- **Animations.** `x.set(withTiming(to, { duration, easing }, callback?))`,
  `withSpring(to, { mass, stiffness, damping, velocity, overshootClamping, ... }, callback?)`
  and `withDelay(ms, animation)`, from JS or from worklets. The graph steps them on the UI
  thread every frame (the UI runtime's `requestAnimationFrame`). Any `set` cancels the
  running animation (its callback gets `false`); a spring that replaces an animation keeps its
  velocity. Numbers animate, and colors (strings) channel by channel. `Easing` has `linear`,
  `quad`, `cubic`, `sin`, `circle`, `exp`, `ease`, `bezier(x1, y1, x2, y2)`, and `in`, `out`,
  `inOut` to shape them. The springs are solved in closed form, not integrated.
- **Decay and composition.** `withDecay({ velocity, deceleration, clamp: [min, max] })` keeps
  going with a velocity that dies down (a fling; the velocity defaults to the animation it
  replaces), closed form too, and stops below `restSpeedThreshold` (1/s) or at the `clamp`
  bound it's moving towards. `withSequence(a, b, ...)` runs animations one after another, each
  from where the last ended, with its velocity; `withRepeat(animation, count = 2, reverse,
  callback?)` runs one `count` times (0: until cancelled), from its start value each time, or
  there and back with `reverse`. A part's callback runs when it ends; a cancel gives `false`
  to the running part and those not started. Each part has its own start time: a sequence's
  next part, or a repeat's next run, starts at the frame the last one ended.
- **Colors.** A color key (`backgroundColor`, `color`, `borderColor`, ...) can hold a UI value
  that produces CSS color strings: hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`, named colors. The
  graph converts them on the UI thread (`colors.ts`, a worklet port of RN's `normalizeColor`).
  `interpolateColor(v, inputRange, colors)` and `interpolate(v, inputRange, outputRange,
  "clamp"?)` are worklets for memos, and `processColorUI(color)` turns a CSS color into Fabric's
  color number there, for a native prop that holds a color inside a struct (an SVG brush).
- **Lifetimes.** Values, memos, `toJS` watchers and a node's bindings are disposed with the
  reactive owner that created them; disposing a value stops its animation.

- **Babel plugin** (`@vipierozan99/solid-native-core/babel`, before `react-native-worklets/plugin`; the preset lists both).
  It makes functions passed to `createUIMemo`, `createUIEffect` or `runOnUISync`, given to
  `on<Event>UI` props (core `TextInput`'s `onChangeUI` among them), worklets:
  literals, functions the same file declares and names there (not reassigned), and either
  branch of `a ? f : g` or `a && f`. It fails the build when a
  worklet reads a JS signal (§9.3): a binding made by `createSignal`, `createMemo`,
  `createStore`, `createProjection`, `createOptimistic(Store)` or `createDeferred` from
  `solid-js`, in a scope around the worklet. On the UI thread that read would be a call back
  to JS, which throws. Passing one to `scheduleOnRN` is allowed. It works on bindings, so a
  signal that reaches a worklet through props or a helper isn't caught.

- **UI-thread events.** A prop `on<Event>UI` (`onScrollUI`, `onTouchMoveUI`, ...) takes a
  worklet that runs on the UI thread for that native event (`topScroll`, `topTouchMove`),
  with the event's payload (RN's `nativeEvent`: `contentOffset` for scrolls, `pageX`,
  `changedTouches`, ... for touches). A touch on a descendant counts. A non-touch event
  (`topScroll`, ...) with no JS handler of the same name on the node stops there: JS doesn't
  wake for it. With one (`onScroll` next to `onScrollUI`), it goes on to JS too; adding or
  removing the JS handler later switches this. Touches always go on to JS.
- **Gestures** are `@vipierozan99/solid-native-gestures` (docs/gestures.md): a gesture whose callbacks are
  worklets runs them on the UI thread, through the same event listener. This package's own
  `pan` was removed for it: one gesture system, in which scroll views and presses take part.
  `pan({ axis: "x", onStart, onEnd })` is now `createPanGesture({ activeOffsetX: [-10, 10],
  failOffsetY: [-10, 10], onActivate, onDeactivate })` in a `GestureDetector`.

- **Props.** Any prop, not only a style key, can hold a UI value (`strokeDashoffset={offset}`
  on an SVG path): Reanimated's `useAnimatedProps`. Like a style key, the prop then belongs to
  the UI thread for the node's life, plain values included; JS never commits it.

Colors that aren't strings (`PlatformColor`) aren't supported in UI values.

## Refs

A view, for worklets: Reanimated's `useAnimatedRef`, `measure`, `scrollTo`, `dispatchCommand`
and `useScrollViewOffset`. Demo: the example's "Refs on the UI thread" (`--es screen refs`).

```tsx
import { createScrollOffset, createUIRef, measure, scrollTo } from "@vipierozan99/solid-native-animated";

const list = createUIRef();
const offset = createScrollOffset(list);          // a UI value: the list's scroll offset (y)
const jump = createTapGesture({
  onActivate: () => {
    "worklet";
    scrollTo(list, 0, 1200, true);                // the list's scrollTo command, from the UI thread
    const layout = measure(list);                 // {x, y, width, height, pageX, pageY}, or null
  },
});

<ScrollView ref={list} onScrollUI={…}>…</ScrollView>
<View style={{ opacity: createUIMemo(() => interpolate(offset(), [0, 300], [1, 0])) }} />
```

- `createUIRef()` is a ref callback: pass it as `ref`. JS gets the host node as `ref.node`. In a
  worklet, it reads as the node's native handle once the node is committed, null before and
  after; the read is tracked, so a memo that measures runs again when the node mounts.
- `measure(ref)` reads the node's layout from its surface's current shadow tree, synchronously,
  with RN's own `measure` (`dom::measure`). The UI thread commits its updates to that tree, so
  animated layout and transforms show. Layout changes aren't tracked: measure from an event, a
  gesture or a frame, not as a dependency.
- `scrollTo(ref, x, y, animated)` and `dispatchCommand(ref, name, args)` send a view command from
  the UI thread, the way a `TextInput` without core's Android library writes text: straight to the scheduler's
  delegate (on Android, `FabricUIManager.dispatchCommand`), which runs it at the next frame's
  mount. `UIManager::dispatchCommand` would go through the JS thread.
- `createScrollOffset(ref, { horizontal? })` is the offset of the scroll view the ref is on, as
  a UI value, from its `topScroll` events. It goes with the ref if it moves to another node, and
  sits beside the node's own `onScrollUI`: a node can have several UI handlers per event. Native
  keeps the events from JS unless the node also has a JS `onScroll`.
- Checked on the emulator (`apps/example/e2e/refs.e2e.ts`): a tap gesture's `scrollTo` put row
  20 at the list's top and the offset read 1200; a finger's scroll moved the offset; `measure`
  gave the box's size and page position as the test agent reads them.

## Keyboard

The soft keyboard as UI values, frame by frame (`src/keyboard.tsx`):

```tsx
import { KeyboardProvider, keyboardHeight, keyboardProgress, createUIMemo } from "@vipierozan99/solid-native-animated";

<KeyboardProvider>                                   {/* once, at the root */}
  <App />
</KeyboardProvider>

const height = keyboardHeight();                     // anywhere: one value for the app
const progress = keyboardProgress();
<View style={{ transform: [{ translateY: createUIMemo(() => -height()) }] }} />   // rides the keyboard
<View style={{ opacity: progress }} />                                            // fades in with it
<KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>…</KeyboardAvoidingView>
```

- `keyboardHeight()` (dp, 0 when hidden) and `keyboardProgress()` (0 to 1) are UI memos: they go
  in styles and other memos, and JS doesn't run as they change. `toJS` mirrors a coarse view
  of them to JS (`createUIMemo(() => progress() > 0)`). They're one pair of values for the
  app, made on first use and never disposed, since there's one keyboard: they work anywhere,
  with no owner too (a handler, after an `await`). A mounted provider feeds them; with none,
  they stay 0, and dev warns once. They used to come from a context and threw outside a
  provider, and after an `await` (no owner, so no context): a provider per subtree models
  nothing, since every provider would see the same keyboard.
- Core's `KeyboardAvoidingView` below a provider moves with the keyboard: the part of it the
  keyboard covers is a UI memo. `padding` animates `paddingBottom`, `height` animates
  `marginBottom` (it shrinks the view in its parent's layout without measuring it each frame),
  and `position` animates its content's `translateY` (no layout). Padding and margin are layout
  props: a layout pass per frame, on the UI thread. Without a provider it jumps once the
  keyboard has moved, as before. Core can't make UI values, so the provider hands core the
  animated version through a context (`KeyboardAvoidingContext`).
- The source is react-native-keyboard-controller's native view (`KeyboardControllerView`), an
  optional peer of this package. Only its native side is used: it sends a Fabric event per
  keyboard frame (Android 11+'s inset animation callback, iOS's keyboard frame), and
  `on<Event>UI` handlers set the two UI values. As the library does, Android listens to
  `topKeyboardMove`, `topKeyboardMoveEnd` and `topKeyboardMoveInteractive` (a drag, with
  `keyboardDismissMode="interactive"`), iOS to `topKeyboardMoveStart` and the drag.
- Why not the keyboard events JS already gets: Android sends `keyboardDidShow` only once the
  keyboard has finished moving, with no duration, so anything timed from it trails the keyboard.
- On the emulator (release, the example's "Keyboard" screen, `--es screen keyboard`), recorded
  at 60 fps: opening, the composer and the riding button moved together over 17 frames of
  ease-out and stopped on the keyboard's top edge (the keyboard reported 336 dp; the composer
  ended at y = 1517 px, the keyboard began at 1518). Closing, they stayed on the keyboard's edge
  in every frame it was drawn. Gboard there slides down about 70 dp while it fades, and the
  system then reports 0: the views follow the system's insets, as any app does. `height`
  shrank the view to end at the keyboard; `position` moved the content up by the same amount.
- The window is the full screen under edge to edge (914 dp on the emulator), the same frame
  the keyboard's height is measured in, so the avoiding view's gap needs no correction.
- The demo pads its composer by the safe-area bottom inset less the keyboard's height
  (`toUI(() => insets().bottom)` in a memo with `keyboardHeight()`): clear of the navigation
  bar while the keyboard is down, flush with it when it's up.

### Swipe to dismiss

`KeyboardGestureArea` drags the keyboard with the finger on Android 11+, as iOS's
`keyboardDismissMode="interactive"` does: swipe down over a chat's messages and the keyboard
follows, then flings shut or back open on release. It's react-native-keyboard-controller's
native view group: it watches the touches going to its children without consuming them, so the
list inside still scrolls and its rows still press (they're gestures in our system). The drag
comes out as `topKeyboardMoveInteractive`, which `KeyboardProvider` listens to:
`keyboardHeight()` and the avoiding view follow it.

```tsx
<KeyboardProvider>
  <KeyboardGestureArea style={{ flex: 1 }} offset={64}>   {/* offset: the composer's height */}
    <ScrollView keyboardDismissMode="interactive">…</ScrollView>
  </KeyboardGestureArea>
  <Composer />
</KeyboardProvider>
```

- Props: `interpolator` (`"ios"`, the default: the keyboard moves once the finger reaches it;
  `"linear"`: with any drag in the area), `enableSwipeToDismiss` (default true),
  `showOnSwipeUp`, `offset` (dp above the keyboard where the finger already moves it),
  `textInputNativeID` (only while that input is focused).
- It's a wrapper, not something `ScrollView`'s `keyboardDismissMode="interactive"` turns on by
  itself: wrapping the scroll view for you would take its place in the layout, and its style
  (a fixed height, margins) would land on the wrong view. On iOS the scroll view's own prop does
  it natively; there, the area does nothing.
- Checked on the emulator (`apps/example/e2e/keyboard.e2e.ts`, the Keyboard demo): a 900 ms drag
  from the list's top down past the keyboard closed it (height 336 dp to 0); a 60 dp drag that
  didn't reach it left it open. With `enableSwipeToDismiss` forced off, the first test fails.
- Android 10 and older keep the plain show and hide.

## Compared with Reanimated

Solid Native doesn't use Reanimated. This package is built on the same base
(`react-native-worklets` for the UI runtime, and RN's C++ `AnimationBackend` to commit), and
keeps Reanimated's names where it can.

| Reanimated | Here |
|---|---|
| `useSharedValue(0)` | `createUIValue(0)` |
| `sv.value` in a worklet; `sv.value = v` | `x()` (tracked); `x.set(v)` |
| `sv.value` read from JS (synchronous) | `readOnUI(x)`, which blocks as Reanimated's does (`runOnUISync`); a `set` from the same task isn't seen until its commit. `toJS(x)` mirrors it into a JS signal instead, at most once per UI flush |
| `sv.value = v` from JS (lands on the UI thread when it gets there) | `x.set(v)`: delivered with the JS commit of the same task, so it lands in the same frame as the JS changes made alongside it |
| `useDerivedValue(() => ...)` | `createUIMemo(() => { "worklet"; ... })`, which depends on what it read last time, as a Solid memo |
| `useAnimatedStyle(() => ({ opacity: sv.value }))` on an `Animated.View` | A UI value or memo directly in any component's style: `<View style={{ opacity: x }} />`. No `Animated.*` components |
| `useAnimatedProps` | A UI value in any prop ("API", Props) |
| JS state used in a worklet (captured as of the render) | `toUI(() => jsValue())`: a UI value that follows the JS expression. The Babel plugin fails the build when a worklet reads a JS signal |
| `useAnimatedReaction`, `runOnJS` | `createUIEffect` on the UI thread; `toJS` for values; `scheduleOnRN` to call JS from a worklet |
| `useAnimatedScrollHandler`, `useEvent` | `on<Event>UI` props (`onScrollUI`, `onTouchMoveUI`): any Fabric event, on the UI thread |
| `withTiming`, `withSpring`, `withDecay`, `withDelay`, `withSequence`, `withRepeat`, `Easing`, `interpolate`, `interpolateColor` | The same names, with their main options (API above); `interpolate` takes `"clamp"` or nothing, not Reanimated's per-side extrapolation. Springs and decay are solved in closed form |
| `cancelAnimation(sv)` | Any `set` cancels the running animation (its callback gets `false`) |
| `entering`, `exiting`, `layout`, `sharedTransitionTag`, `FadeIn`..., `Keyframe` | The same props and builders (docs/transitions.md), on a different mechanism |
| Gesture callbacks as worklets (RNGH with Reanimated) | `@vipierozan99/solid-native-gestures`: callbacks marked `"worklet"` run on the UI thread through this package's event listener (docs/gestures.md) |
| Reanimated's Babel plugin makes hook callbacks worklets | `@vipierozan99/solid-native-core/babel` makes functions given to `createUIMemo`, `createUIEffect`, `runOnUISync`, `on<Event>UI` (`TextInput`'s `onChangeUI` too) worklets (literals, or named functions declared in the same file); elsewhere (gesture callbacks) write `"worklet"` |
| `useAnimatedKeyboard` | `keyboardHeight()`, `keyboardProgress()` below a `KeyboardProvider` ("Keyboard") |
| `useAnimatedRef`, `measure`, `scrollTo`, `dispatchCommand` | `createUIRef`, `measure`, `scrollTo`, `dispatchCommand` ("Refs") |
| `useScrollViewOffset` | `createScrollOffset(ref)` ("Refs") |

Under the hood it differs in two ways that show:

- **Lifetimes follow Solid owners**, not hooks. A value, memo or binding made in a component
  lives until that component's owner is disposed; there are no dependency arrays.
- **Commits.** Like Reanimated's default, the UI thread's writes go through shadow tree
  commits, one per flush, layout props included ("How it works"). JS's writes ride the
  renderer's commit instead of a separate hop, which is what puts them in the same frame.

## Setup

The app needs `react-native-worklets` 0.14 (its Babel plugin, after this package's) and two
React Native feature flags, set before React Native starts (`MainApplication.kt`; Expo apps get
them from `@vipierozan99/solid-native-expo`'s config plugin):
- `useSharedAnimatedBackend` creates RN's C++ `AnimationBackend` (`Scheduler.cpp`). Without the
  backend, the first UI value throws.
- `cxxNativeAnimatedEnabled` (Android): without it, Android's binding drops the backend's
  non-layout updates. It also switches RN's Animated to its C++ implementation, which a
  React-free app doesn't use.

They're set with `dangerouslyForceOverride`, after `loadReactNative`, with a provider that
delegates to the stable defaults. RN names both "unstable"/"experimental": pin the RN version.
The package's C++ module, SolidUI, is autolinked like the renderer's.

Worklets has no React imports, but imports `TurboModuleRegistry` from `react-native`'s index,
which can load all of RN, React included. `@vipierozan99/solid-native-metro-config` resolves that import to
its React-free `react-native` (docs/dx.md, "Libraries"). Worklets adds about 400 KB to the
release bundle.

Import the package once in the app's entry, after the renderer's setup (`import
'@vipierozan99/solid-native-animated'`, as `apps/example/index.js` does). Importing it installs the UI
thread, and Metro's inline requires load a module only when one of its exports is first
used: a screen whose only UI-thread code is an `on<Event>UI` prop (a `TextInput`'s `onChangeUI`)
would otherwise render with no UI thread, and its handlers would be plain props.

## How it works

**The graph** (`src/graph.ts`) runs on the worklets UI runtime as one installed worklet:
values, memos and bindings (one per node with UI-owned style keys), with push-pull
invalidation: a write marks memos stale and bindings dirty; a flush, at the end of the UI
runtime's current job, reruns dirty bindings, which pull memos.

**Handles.** On JS, a UI value is a function (so `x()` type-checks in worklets). Worklets
would copy a plain function as a call back to JS, so each handle is mapped
(`setSerializableMapping`) to an object that a custom serializable turns into the graph's
reader on the UI runtime (`src/native.ts`).

**Native** (core's `cpp/SolidCoreModule.cpp`; animated's `cpp/SolidUIModule.cpp` keeps layout transitions). The graph hands `[target, props, layout]` updates, as raw
props, to RN's `AnimationBackend`, and the applier commits all of them, layout or not, to the
shadow tree: one commit per flush, mounted at once, as Reanimated does by default. The
backend's other path, writing non-layout props straight to the views, was used until the
benchmark against Reanimated showed what it costs on Android (see "Two React Native behaviors"
below).

**RN's AnimationBackend** (`react/renderer/animationbackend`, RN 0.88) does the native work, so
there's no commit hook or frame loop of our own:
- `AnimationBackend::start(callback)` calls back on the UI thread every frame
  (`AndroidAnimationChoreographer` on Android) with mutations: node family, tag, props, and
  whether they affect layout.
- Updates are committed to the shadow tree from the UI thread (`ShadowTree::commit` with
  `cloneMultiple`), so Yoga lays them out.
- An `AnimatedPropsRegistry` keeps the latest animated props per node, and a
  `UIManagerCommitHook` applies them to every commit. That's why a JS commit built from the
  renderer's mirror, which knows nothing of UI values, doesn't reset them.
- `pushAnimationMutations(callback)` applies one batch at once, on the calling thread.
- It works on `ShadowNodeFamily`, which stays the same across clones, so a binding can target a
  `HostNode` once it has a ShadowNode.

Every API used is exported from `libreactnative.so`, with headers in the prefab.

**JS to UI** (architecture §9.1). JS's changes (`set`, `toUI`, new and changed bindings) wait
for the renderer's commit. Then, in the same rendering update (the renderer's `afterCommit`),
they're delivered with `runOnUISync`, which runs the graph on the JS thread while holding the UI
runtime's lock (it doesn't switch threads). They go through one commit, which also mounts the JS
commit they follow: they land in the same frame ("Same frame" below). A task that only sets UI
values still gets a rendering update.

**UI to JS** (`toJS`). A watcher in the graph reruns like a binding; when its value changed, it
goes back with the flush's others through one `scheduleOnRN`.

**Events.** React Native offers every event to the UIManager's listeners first, synchronously,
on the thread that dispatches it: the main thread, for scrolls and touches on Android (logged:
all of them). The applier's listener (core's `cpp/SolidCoreModule.cpp`) matches the target against the
nodes that have UI handlers (for touches, its ancestors too), queues the match, and runs the
graph's dispatcher on the UI runtime with worklets' stable C++ API (`runSyncOnRuntime`, which
takes the runtime's lock). The dispatcher is a worklet serialized by worklets
(`createSerializable`), not a `jsi::Function`, so the applier holds no JS-runtime value and a
JS reload releases it with the applier. The listener's return value keeps the event from JS
(the consume rule above): the graph tells the applier per node and type, and the renderer
reports changes to the node's JS handlers (`jsHandlerChanged`). The dispatcher takes the queued events from native, so the payload
only becomes a JS value inside the lock, and calls the handlers. Their `set`s flush when the
runtime drains its microtasks, right after: one batch of view writes per event, on the main
thread. The package links against worklets' prefab for this.

**A node waiting for its first commit doesn't ask for one.** JS hands the UI thread a bind
for a node once that node is in the committed tree (it needs a native side). Until then the
bind waits for the next commit, which the node's insertion asks for. It used to ask for one
itself, so a node that never mounted made a commit after every commit, forever, in microtasks:
a view with a UI value shown and hidden in the same task, or one under a root whose render
threw, froze the JS thread. A disposed node's waiting binds are dropped (`deliver` and
`unbind` in `src/core.ts`; `test/delivery.test.tsx`).

**Worklets are checked.** `createUIMemo`, `createUIEffect`, `runOnUISync` and `on<Event>UI` throw
when given a plain function (worklets' `isWorkletFunction`), with what to do. Serialized for the UI runtime, one crashed the
app with a segfault and no message. The check runs in release builds too: it reads one property,
on calls that aren't per frame. Checked in a release build: an unmarked function passed to
`createUIMemo` logged the message instead of crashing natively.

What the plugin can't see still needs `"worklet"`: a function from props, from another module,
or helpers called from inside a worklet (`src/animations.ts`). In this package's own files the
plugin also takes `createUIMemo` imported by relative path from its modules (`./core`), so
`keyboard.tsx` writes no `"worklet"`. Alternatives considered: a lint rule (another tool to set
up; the plugin already runs on every file), and keeping the check dev-only (a crash with no
message in release, for a check that costs nothing).

**Keys stay UI-owned.** Once a node's style key has held a UI value, later values of that key
(static ones too) go through the UI thread. Otherwise the backend's registry, which re-applies
the last UI value to every JS commit, would hide them. A removed key is sent as `null`, which
resets the prop and makes the registry forget it.

## Two React Native behaviors this depends on

- **Direct writes are expensive on Android, and pin the prop.** The backend's direct path
  (`synchronouslyUpdateViewOnUIThread`) makes a JNI map per view per frame, and Android copies
  it into Java maps to lay the last direct value over every later commit's value for that
  prop (`SurfaceMountingManager.storeSynchronousMountPropsOverride`, flag
  `overrideBySynchronousMountPropsAtMountingAndroid`, on by default). With 800 animated views
  on the emulator, that copy was 15% of the main thread (simpleperf) and most of the Java
  garbage; the commit path, which Reanimated uses by default, has neither. Turning the flag
  off was faster still, but without the override, a JS commit (which the backend's commit hook
  fills with the registry's values as of that commit) mounted after a UI frame would show the
  previous frame's values for a frame. The applier used the direct path for the UI thread's
  own changes until then, and had to track pinned props: a prop written directly could only
  be changed directly again, so JS's changes to it waited for the next frame callback.
- **Direct writes are main-thread only.** `FabricUIManager.synchronouslyUpdateViewOnUIThread`
  asserts the UI thread in debug builds and doesn't check at all in release. An early applier
  wrote JS's non-layout values directly from the JS thread (inside `runOnUISync`): in release
  it worked, touching Android views off the main thread.
- **On Android, the commit path only carries layout props and raw props.** A typed non-layout
  prop (`AnimatedPropsBuilder::setTransform`) changes the C++ props, but Android's mount sends
  views the raw props, so the view never sees it. Raw props (`AnimatedPropsBuilder::rawProps`)
  and layout props arrive, and the commit hook keeps raw props too. Everything is sent as raw
  props.

## Same frame

A value JS hands to the UI graph must reach the screen in the same frame as the commit that goes
with it (architecture §9.1). Checked with the `frame` screen (`src/SameFrame.tsx`) and a
per-frame sampler (`FrameSampler.kt`):

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen frame --es scenario <when>:<kind>[:busy<ms>]
adb logcat -s FrameSampler:I
```

Every 20–60 ms (400 steps), one JS task changes box A's opacity through an ordinary commit and box
B's translateX or width through the path under test. Both encode the same step. The sampler reads
both views right before every drawn frame (`OnPreDrawListener`, after that frame's mounting) and
logs a `MISMATCH` when they disagree. `busy<ms>` keeps the task running after its changes. The
`toUI` scenarios (`--es scenario toUI[:width][:busy<ms>]`) test the package itself. The others
push through the backend from a measurement module in the example (`SolidUISpike.cpp`, with
`src/UISpike.tsx`), which also showed that UI-thread values keep moving while JS is blocked and
survive JS commits.

Emulator, release build, mismatched drawn frames over 400 steps (the 100 ms runs stopped after
271), 2026-12-05 (9b818da):

| When B is pushed | What | Work after the push | Mismatches |
|---|---|---|---|
| Control: B is an ordinary prop in the commit | translateX | 0 / 8 / 100 ms | 0 / 0 / 0 |
| During the task, before the commit | typed translateX | 0 | 380, B never moves |
| During the task, before the commit | raw translateX, width | 0 / 8 ms | 0 / 0 |
| During the task, before the commit | width | 16 / 32 / 100 ms | 394 / 400 / 271 (every step) |
| During the task, before the commit | raw translateX | 100 ms | 271 (every step) |
| In the rendering update, after the commit | raw translateX, width | 0 / 8 / 100 ms | 0 / 0 / 0 |

- **Pushing during the task is a race.** The backend mounts at once, and the JS commit follows at
  the end of the task. When the rest of the task takes more than about a frame, B is drawn a
  frame ahead of A.
- **Pushing right after the renderer's commit, in the same rendering update, holds.** The push
  mounts the latest revision, which already includes the JS commit. That's what `toUI` does; its
  scenarios showed no mismatch at 0, 8 and 100 ms of work, before and after the move of every UI
  update to the commit path.

## Checked on the emulator

- **Demo** (`--es screen animated`, `src/AnimatedDemo.tsx`): a header whose height is a UI memo
  of a `toUI` value and a UI value moved every frame by a worklet, and a box whose translateX
  and opacity follow the same value. Height and translateX stayed in step on every screenshot.
  Toggling `compact` from JS, blocking JS for 3 s, and
  removing and re-adding the box all behave. "Stop at 0" sets the box's value from JS after
  the UI thread has written it every frame: the box stops at x = 0 and stays there over later
  JS commits. The red box's color is an `interpolateColor` of the
  wave (red at the low end, blue at the high end), and a `toJS` readout of the wave, rounded,
  follows it. "Spring" moves a box 250 dp with `withSpring` from JS: it overshoots (to 830 px
  for a 677 px target) and settles on the target; "Timing" eases it with `withTiming`.

The demos below were first recorded with animated's own `pan`, since removed; they now use
`createPanGesture` and were checked again (docs/gestures.md, "Device checks").

- **Gestures** (`--es screen gestures`, `src/GesturesDemo.tsx`): a list's `onScrollUI` shrinks
  the header above it from 160 to 56 dp over the first 300 dp of scroll (420 → 327 → 147 px on
  screen), also while JS is blocked for 3 s. A card follows a `pan` (dragged by 390 × 450 px,
  it moved by the same) and springs back on release with the pan's velocity, overshooting
  first. During a swipe with only `onScrollUI` on the list, no `topScroll` reached JS (34 did
  with an `onScroll` added). A purple card inside the list has its own `pan`: dragged down
  440 px, it moved 440 px and the list didn't scroll; with `claim: false` it moved 4 px and the
  list took the touch. Scroll and pan still work after a JS reload (debug build, Metro), with
  no assertion in logcat.
- **Swipe rows** (`--es screen swipe`, `src/SwipeDemo.tsx`): each row of a 30-row
  `ScrollView` has a `pan({ axis: "x" })`. A slow 84 dp swipe left left the row open on its
  Delete button (96 dp); a fast swipe slid the row out and its `withTiming` callback removed it
  from the JS list through `scheduleOnRN`; tapping Delete on an open row removed it; swiping an
  open row right closed it. A vertical drag starting on a row scrolled the list and left the
  row in place.
- **Motion** (`--es screen motion`, `src/MotionDemo.tsx`): a pulse (`withRepeat` reversed), a
  spinner (`withRepeat` of a linear 360° `withTiming`, as a `rotate` memo) and three bouncing
  dots (`withDelay` then `withRepeat(withSequence(...))`) start from JS when the screen opens.
  A card flung with `pan` + `withDecay`: a gentle fling kept moving after release, 124, 64, 28,
  12 and 8 px per 200 ms, and stopped inside its box, with `toJS` showing where; a fast one
  stopped at both clamp bounds. With JS blocked, the spinner kept turning (112°, 171°, −125°,
  −65° in successive screenshots) and a fling went to the corner.
- **Bottom sheet** (`--es screen sheet`, `src/SheetDemo.tsx`; recorded on the demo's earlier
  hand-built version, now `@vipierozan99/solid-native-bottom-sheet`: docs/bottom-sheet.md): a `pan({ axis: "y" })` drags it
  (a third of the finger's travel past the top); on release it springs, with the release
  velocity, to the snap point nearest 150 ms ahead. The backdrop's opacity is a UI memo of its
  position; JS gets only the snap index (`toJS`), which switches the backdrop's
  `pointerEvents`. A slow drag from the peek settled at half (handle at 1692 px, 1691
  expected), a flick from there at open (956, 956); tapping the backdrop closed it. With JS
  blocked, a drag opened it fully while the JS label still said "closed", and said "open" after.
- **Animation gallery** (`--es screen gallery`, `src/GalleryDemo.tsx`): eight easings (with
  `ease` and an overshooting `bezier`) on one 1.2 s timing, six spring presets, a color
  stepped through with `withTiming` (a box's background and a text's color) and an
  `interpolateColor` memo driving a bar's color as its width grows, each looping with
  `withRepeat(withSequence(...))`. With JS blocked, a 100 ms JS tick counter stayed at 53 over
  three screenshots 0.5 s apart while the dots, springs and colors moved on in each.
- **Same frame**: see "Same frame" above.

## Costs and limits

- **Blocking and deadlocks.** Each task that hands values to the UI thread takes the UI
  runtime's lock once, from JS. If the UI thread is running a worklet (a frame of a UI-side
  animation), JS waits for it to finish: a stall of that worklet's length, not a deadlock.
  A deadlock needs the UI thread to wait on the JS thread while holding the UI runtime's lock.
  In RN 0.88 the UI thread waits on JS only for synchronous events
  (`EventEmitter::experimental_flushSync` and `dispatchEventSynchronously`: on Android only
  `VirtualViewModeChangeEvent`, on iOS `RCTVirtualViewComponentView`) and
  `CallInvoker::invokeSync` (no callers in ReactAndroid). Worklets adds `runOnRNSync`, which
  `invokeSync`s onto JS. So two ways in, neither reachable from this package today:
  - a UI worklet calling `runOnRNSync` while JS is delivering. Don't call it from graph code
    (memos, gesture or scroll handlers);
  - a commit or mount the applier makes on the main thread, inside the lock, that emits a
    synchronous event: a `VirtualView` changing mode. There's no virtual view component in
    `@vipierozan99/solid-native-core`.
  Lock order is otherwise consistent: UI runtime lock, then RN's (registry, shadow tree,
  backend), on both threads. RN never takes the UI runtime's lock.
- **The backend's registry never forgets a node** on its own: unbinding nulls the props, but
  the node's family and props snapshot stay until the surface stops, and the commit hook
  visits every family on each JS commit. The graph empties it: once more nodes have been
  unbound than are bound (and over 32), `receive` clears the registry of their surfaces
  (`clearRegistry`) and commits the live bindings' current props back, on the JS thread inside
  `runOnUISync`, so no JS commit sees the empty registry. Measured with `--es screen leak`
  (`src/RegistryLeak.tsx`: 1,000 boxes with a UI opacity mounted and removed per round):
  without it, a one-label JS commit took 0.5 ms at the start and 1.0 ms after 40,000 removed
  nodes (0.63 ms with static opacity); with it, 0.56 ms. Native heap readings were too noisy
  to show the memory side.
- Bindings of nodes not yet committed wait for their first commit.
- A node with UI-owned style keys is sent `collapsable: false` (unless it sets `collapsable`):
  the UI thread writes to its native view, and Fabric would otherwise flatten a view whose
  committed props don't form one. A `borderRadius` with a UI `backgroundColor` was drawn
  square: the radius alone doesn't form a view, and the color landed without it.
- iOS: the podspec and provider are written but have never compiled. Unchecked there: whether
  the backend drives frames as `AndroidAnimationChoreographer` does, whether the same-frame
  result holds (iOS mounts differently and reads typed props, so the typed-prop gap may not
  exist), and whether iOS needs the same split of paths.
- Touches with a UI handler still reach JS, which wakes for each (see UI-thread events).
