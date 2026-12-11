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

## The model

- **Two graphs, two threads.** JS has Solid's signals; the UI thread has a second, smaller graph
  of UI values and memos, run by worklets. A worklet reads UI values, never JS signals.
- **Crossing over.** JS → UI: `x.set(v)` or `toUI(() => expr)`. Each change rides the commit of
  the task that made it, so it lands in the same frame as that task's other changes. UI → JS:
  `toJS(x)`, a signal updated at most once per UI flush. Mirror something coarse (a boolean, a
  rounded number), not a value that moves every frame.
- **A prop that holds a UI value belongs to the UI thread** for the node's life. Put `x` in a
  style key or any prop and it's driven from the UI thread; JS never commits that key again,
  even when you later give it a plain value.
- **Lifetimes follow Solid owners.** Values, memos, `toJS` watchers and bindings are disposed
  with the owner that made them; disposing a value stops its animation. No dependency arrays.

## API

- `createUIValue(initial)`: in a worklet, `x()` reads it (tracked) and `x.set(v)` sets it, and
  what depends on it updates this frame. From JS, `x.set(v)` sets it with the next commit. JS
  can't read it directly.
- `createUIMemo(worklet)`: a read-only derivation, tracking what it read last time, as a Solid
  memo.
- `createUIEffect(worklet)`: runs now and whenever the UI values it read change, in the same
  frame. For side effects that aren't props. Stops with its owner or when its returned function is
  called.
- `runOnUISync(worklet, ...args)` runs a worklet now and returns its result; JS waits.
  `readOnUI(source)` reads a value from JS the same way. Both are for occasional work, not
  per frame.
- `toUI(fn)`, `toJS(source, initial?)`: see "The model".
- **Animations.** `x.set(withTiming(to, { duration, easing }, callback?))`, `withSpring(to,
  config, callback?)` (keeps the running animation's velocity), `withDecay({ velocity,
  deceleration, clamp })` (a fling), `withDelay(ms, a)`, `withSequence(a, b, ...)`, `withRepeat(a,
  count = 2, reverse, callback?)` (count 0 repeats until cancelled). From JS or worklets. Any
  `set` cancels the running animation; its callback gets `false`. Numbers and color strings
  animate. `Easing` has `linear`, `quad`, `cubic`, `sin`, `circle`, `exp`, `ease`, `bezier`, and
  `in`/`out`/`inOut`. Springs and decay are solved
  in closed form.
- **Interpolation and colors.** `interpolate(v, input, output, "clamp"?)` and
  `interpolateColor(v, input, colors)` are worklets for memos. Color keys accept UI values that
  produce CSS color strings (hex, `rgb()`, `hsl()`, named); `PlatformColor` isn't supported.
  `processColorUI(color)` gives Fabric's color number, for a color inside a native struct (an SVG
  brush).
- **UI-thread events.** `on<Event>UI` props (`onScrollUI`, `onTouchMoveUI`, any Fabric event)
  take a worklet that runs on the UI thread with the event's `nativeEvent` payload. Touches on
  descendants count. These props are core's and work without this package.
- **Gestures**: `@vipierozan99/solid-native-gestures` (docs/gestures.md). Callbacks marked
  `"worklet"` run on the UI thread through the same event listener.
- **Babel plugin** (`@vipierozan99/solid-native-core/babel`, before `react-native-worklets/plugin`;
  the preset lists both). It turns into worklets the functions passed to `createUIMemo`,
  `createUIEffect`, `runOnUISync` and `on<Event>UI` props (`TextInput`'s `onChangeUI` too):
  literals, functions declared and named in the same file, and either branch of `a ? f : g` or
  `a && f`. Anything else needs `"worklet"` written: a function from props or another module, a
  helper called from a worklet, gesture callbacks.

The rest (config fields, types) is in the API reference.

### Gotchas

- **A worklet that reads a JS signal fails the build** (architecture §9.3): on the UI thread that
  read would call back to JS and throw. Bring the value over with `toUI`. The check works on
  bindings from `solid-js` (`createSignal`, `createMemo`, `createStore`, ...) in scope; a signal
  that arrives through props or a helper isn't caught. Passing one to `scheduleOnRN` is fine.
- **A plain function where a worklet goes throws** with what to do (`createUIMemo`,
  `createUIEffect`, `runOnUISync`, `on<Event>UI`). Serialized as-is, it would crash the app
  natively with no message.
- **`readOnUI` right after a JS `set` in the same task gives the old value**: the set lands with
  the task's commit.
- **A non-touch event with only a UI handler stops on the UI thread**: JS doesn't wake for it.
  Add a JS handler (`onScroll` next to `onScrollUI`) and it reaches JS too. Touches always reach
  JS, so a touch with a UI handler still wakes it.
- **Import the package in the app's entry** (see "Setup"), or a screen that only sets transition
  props renders without them.

## Refs

A view, for worklets: Reanimated's `useAnimatedRef`, `measure`, `scrollTo`, `dispatchCommand`
and `useScrollViewOffset`.

```tsx
import { createScrollOffset, createUIMemo, createUIRef, interpolate, measure, scrollTo } from "@vipierozan99/solid-native-animated";
import { createTapGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";

const list = createUIRef();
const offset = createScrollOffset(list);         // a UI value: the list's scroll offset (y)
const top = createTapGesture({
  onActivate: () => {
    "worklet";
    scrollTo(list, 0, 0, true);                  // the scroll view's command, from the UI thread
    const layout = measure(list);                // {x, y, width, height, pageX, pageY}, or null
  },
});

<ScrollView ref={list}>…</ScrollView>
<View style={{ opacity: createUIMemo(() => interpolate(offset(), [0, 300], [1, 0])) }} />
<GestureDetector gesture={top}><Text>Top</Text></GestureDetector>
```

- `createUIRef()` is a ref callback; JS gets the host node as `ref.node`. In a worklet it reads
  as the node's native handle once committed, null before and after. The read is tracked, so a
  memo that measures reruns when the node mounts.
- `measure(ref)` reads the layout from the current shadow tree, synchronously, with UI-thread
  updates included. Layout isn't tracked: measure from an event, a gesture or a frame.
- `scrollTo` and `dispatchCommand(ref, name, args)` send a view command from the UI thread,
  straight to the mounting layer, without going through JS.
- `createScrollOffset(ref, { horizontal? })` follows the ref if it moves to another node, and
  sits beside the node's own `onScrollUI`.

## Keyboard

The soft keyboard as UI values, frame by frame:

```tsx
import { KeyboardProvider, keyboardHeight, keyboardProgress, createUIMemo } from "@vipierozan99/solid-native-animated";

<KeyboardProvider>                                   {/* once, at the root */}
  <App />
</KeyboardProvider>

const height = keyboardHeight();                     // anywhere: one value for the app
<View style={{ transform: [{ translateY: createUIMemo(() => -height()) }] }} />   // rides the keyboard
<View style={{ opacity: keyboardProgress() }} />                                  // fades in with it
<KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>…</KeyboardAvoidingView>
```

- `keyboardHeight()` (dp, 0 when hidden) and `keyboardProgress()` (0 to 1) are UI memos, one
  pair for the app, made on first use and never disposed: they work with no owner too (a
  handler, after an `await`). Without a mounted provider they stay 0 and dev warns once.
- Core's `KeyboardAvoidingView` under a provider animates with the keyboard: `padding` animates
  `paddingBottom`, `height` animates `marginBottom`, `position` animates its content's
  `translateY` (no layout pass per frame). Without a provider it jumps once the keyboard has
  moved, as RN's does.
- The source is react-native-keyboard-controller's native view, an optional peer; only its
  native events are used. JS's `keyboardDidShow` isn't: Android sends it only once the keyboard
  has stopped, so anything timed from it trails the keyboard.
- Demo: the example's `keyboard` screen. Its composer is padded by the safe-area inset less the
  keyboard's height (`toUI(() => insets().bottom)` in a memo with `keyboardHeight()`).

### Swipe to dismiss

`KeyboardGestureArea` drags the keyboard with the finger on Android 11+, as iOS's
`keyboardDismissMode="interactive"` does. It watches the touches going to its children without
consuming them, so the list inside still scrolls and its rows still press.

```tsx
<KeyboardProvider>
  <KeyboardGestureArea style={{ flex: 1 }} offset={64}>   {/* offset: the composer's height */}
    <ScrollView keyboardDismissMode="interactive">…</ScrollView>
  </KeyboardGestureArea>
  <Composer />
</KeyboardProvider>
```

Props: `interpolator` (`"ios"`, the default: the keyboard moves once the finger reaches it;
`"linear"`: with any drag), `enableSwipeToDismiss`, `showOnSwipeUp`, `offset`,
`textInputNativeID`. It's a wrapper rather than something `keyboardDismissMode` turns on by
itself, because wrapping the scroll view for you would move its style onto the wrong view. On iOS
the scroll view's prop does it natively and the area does nothing. Android 10 and older keep
plain show and hide.

## Compared with Reanimated

Solid Native doesn't use Reanimated. This package is built on the same base
(`react-native-worklets`, RN's C++ `AnimationBackend`) and keeps Reanimated's names where it can.

| Reanimated | Here |
|---|---|
| `useSharedValue`, `useDerivedValue`, `useAnimatedReaction` | `createUIValue`, `createUIMemo`, `createUIEffect` |
| `sv.value` in a worklet; `sv.value = v` | `x()` (tracked); `x.set(v)` |
| `sv.value = v` from JS (lands whenever it gets there) | `x.set(v)`: lands in the same frame as the task's JS changes |
| `sv.value` read from JS | `readOnUI(x)` (blocks), or `toJS(x)` as a signal |
| `useAnimatedStyle`, `useAnimatedProps`, `Animated.View` | A UI value straight in any style key or prop. No `Animated.*` components |
| JS state captured in a worklet as of the render | `toUI(() => jsValue())`; reading a JS signal fails the build |
| `useAnimatedScrollHandler`, `useEvent` | `on<Event>UI` props |
| `runOnJS` | `scheduleOnRN` |
| `cancelAnimation(sv)` | Any `set` cancels |
| `interpolate` extrapolation options | `"clamp"` or nothing |
| `useAnimatedKeyboard` | `keyboardHeight()`, `keyboardProgress()` under a `KeyboardProvider` |
| `useAnimatedRef`, `useScrollViewOffset` | `createUIRef`, `createScrollOffset` |
| Hook callbacks made worklets automatically | The functions listed under "Babel plugin"; elsewhere write `"worklet"` |

The animations, `Easing`, `measure`, `scrollTo`, `dispatchCommand`, the transition props and
builders (docs/transitions.md) keep their Reanimated names. Gesture callbacks: docs/gestures.md.

## Setup

- `react-native-worklets` 0.14, with its Babel plugin after core's.
- Two React Native feature flags, set before React Native starts (`MainApplication.kt`; Expo apps
  get them from `@vipierozan99/solid-native-expo`'s config plugin): `useSharedAnimatedBackend`
  (without it, the first UI value throws) and, on Android, `cxxNativeAnimatedEnabled` (without
  it, non-layout updates are dropped). They're set with `dangerouslyForceOverride` after
  `loadReactNative`. RN marks both unstable: pin the RN version.
- `@vipierozan99/solid-native-metro-config`, which resolves worklets' `react-native` import to a
  React-free one (docs/dx.md, "Libraries"). Worklets adds about 400 KB to the release bundle.
- `import '@vipierozan99/solid-native-animated'` once in the app's entry, after the renderer's
  setup, as `apps/example/index.js` and the templates do. Importing it installs the graph and the
  transition props; Metro's inline requires would otherwise load it only at its first use.

## How it works

**The graph** (`src/graph.ts`) is one worklet installed on the UI runtime, extending core's
UI-thread layer: values, memos, and a binding per node with UI-owned keys. A write marks memos
stale and bindings dirty; a flush, at the end of the UI runtime's current job, reruns dirty
bindings, which pull memos. On JS a UI value is a function (so `x()` type-checks in worklets),
mapped for serialization to the graph's reader on the UI runtime (`src/native.ts`).

**Commits.** Each flush hands the changed props to RN's `AnimationBackend`, which commits them to
the shadow tree from the UI thread, layout props included: Yoga lays them out, and one commit per
flush mounts at once, as Reanimated does by default. The backend's `AnimatedPropsRegistry`
re-applies the latest animated props to every commit, so a JS commit built from the renderer's
mirror, which knows nothing of UI values, doesn't reset them. That's also why a key stays
UI-owned: a later JS value would be hidden under the registry's. A removed key is sent as `null`.
The backend runs the frame callback (`AnimationBackend::start`), commits
(`ShadowTree::commit`) and keeps the registry, all exported from `libreactnative.so`: there's no
commit hook or frame loop of our own. It targets `ShadowNodeFamily`, which survives clones.

**JS to UI** (architecture §9.1). JS's changes wait for the renderer's commit, then go over in
the same rendering update (`afterCommit`) with `runOnUISync`, which runs the graph on the JS
thread under the UI runtime's lock. Their commit also mounts the JS commit they follow: one frame.
A node's binding is handed over once the node is in the committed tree; until then it waits for
the commit its insertion asks for, and never asks for one itself (a node that never mounts would
otherwise cause a commit after every commit).

**UI to JS.** A `toJS` watcher reruns like a binding; changed values go back together through one
`scheduleOnRN` per flush.

**Events.** RN offers every event to the UIManager's listeners first, synchronously, on the
thread that dispatches it (the main thread for scrolls and touches on Android). Core's listener
(`cpp/SolidCoreModule.cpp`) matches the target, and for touches its ancestors, against nodes with
UI handlers, and runs the graph's dispatcher on the UI runtime. Its return value is what keeps an
event from JS. The handlers' `set`s flush right after: one batch of view writes per event.

## Two React Native behaviors this depends on

The backend can also write non-layout props straight to views. That path isn't used:

- **On Android, direct writes are costly and pin the prop.** Each makes a JNI map per view per
  frame, and Android keeps the last direct value over every later commit's
  (`overrideBySynchronousMountPropsAtMountingAndroid`). At 800 animated views that was 15% of the
  main thread, and a prop written directly could only change directly again, so JS's changes to
  it would wait for the next frame callback.
- **Direct writes are main-thread only**, unchecked in release: one from the JS thread (inside
  `runOnUISync`) would touch views off the main thread silently.

And on the commit path, Android's mount sends views the raw props, so typed animated props never
arrive. Everything is sent as raw props.

## Same frame

A value JS hands to the UI graph reaches the screen in the same frame as the commit that goes with
it (architecture §9.1). Checked on the emulator with the `frame` screen and a per-frame sampler:

```bash
adb shell am start -n com.solidexample/.MainActivity --es screen frame --es scenario <when>:<kind>[:busy<ms>]
adb logcat -s FrameSampler:I
```

One JS task changes box A through an ordinary commit and box B through the path under test; the
sampler reads both before every drawn frame and logs `MISMATCH` when they disagree. `toUI`
scenarios show no mismatch at 0, 8 and 100 ms of extra work. Pushing during the task, before the
JS commit, puts B a frame ahead whenever the task runs past a frame: that's why delivery waits
for `afterCommit`.

## Demos

Example screens (`--es screen <id>`, or the playground menu): `animated` (memos, `toUI`, `toJS`,
springs, and a button that blocks JS for 3 s), `gestures` (an `onScrollUI` header, a pan that
springs back, a pan inside a list), `swipe` (swipe-to-delete rows), `motion` (repeat, sequence,
delay, decay), `gallery` (easings, springs, colors), `refs`, `keyboard`, `sheet`
(docs/bottom-sheet.md), `frame` ("Same frame") and `leak` ("Costs and limits"). Animations,
scroll handlers and gestures on the UI thread keep moving while JS is blocked.

## Costs and limits

- **Blocking, not deadlocks.** Each task that hands values over takes the UI runtime's lock once;
  if a UI worklet is running, JS waits for it. A deadlock needs the UI thread to wait on JS while
  holding that lock. Two ways in, neither reachable from this package: calling worklets'
  `runOnRNSync` from graph code (memos, gesture or scroll handlers), which you shouldn't, or a
  synchronous RN event (a `VirtualView` changing mode) during the applier's commit; core has no
  virtual view.
- **The backend's registry never forgets a node on its own.** The graph clears it once more nodes
  have been unbound than are bound (and over 32), then commits the live bindings back. With 1,000
  boxes mounted and removed per round (`--es screen leak`), a one-label JS commit takes 0.56 ms
  after 40,000 removed nodes.
- A node with UI-owned keys is sent `collapsable: false` (unless it sets `collapsable`), since
  the UI thread writes to its native view and Fabric would otherwise flatten it.
- **iOS:** the podspec and provider are written but have never compiled. Unknown there: whether
  the backend drives frames as on Android, and whether the same-frame result holds.
