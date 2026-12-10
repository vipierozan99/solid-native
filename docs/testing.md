# Testing

How Solid Native is tested: unit tests for apps (`@vipierozan99/solid-native-testing`), the repo's
JS and C++ unit tests, and scenario tests that run the example app on an Android emulator.

## Layers

| Layer | What it exercises | Runs | Command |
|---|---|---|---|
| L1, JS units | Every package's `test/` and the template's, on a fake Fabric | Node, CI | `pnpm test` |
| L2, C++ units | The mount pipeline's rewrites (`rewrites_test.cpp`), randomized seeds, UBSan | Host C++, CI | `pnpm test:cpp` |
| L3, scenario tests | The real app, Fabric, LayoutAnimator and Android views; asserts on the app's state, the animator's trace and pixels | Emulator | `pnpm test:e2e` |

**L1.** Vitest, with the same plugin apps use ("Testing an app"): JSX compiled as Metro does
(Solid's universal transform onto `@vipierozan99/solid-native-renderer`) and RN's real style
converters. Native is `packages/renderer/src/testing/fake-fabric.ts`: an in-memory
`nativeFabricUIManager` that enforces Fabric's rules (committed nodes are sealed, clones merge
props, `completeRoot` replaces the tree) and counts calls. RN modules that can't load in Node are
stubs in `packages/renderer/src/testing/react-native/`.

**L2.** `scripts/test-cpp.sh` builds `packages/*/cpp/test/*_test.cpp` and runs each under UBSan with
a seed count. The tests use no React Native or Android types, so they run on the machine: on Linux
x86_64 with the NDK's clang, as a static binary (UBSan traps), else with the machine's C++
compiler. `--device` builds for the connected device's ABI and runs there over adb.

On-device tooling that isn't tests: `pnpm bench` and friends launch screens with
`am start --es screen … --es scenario …` (`apps/example/src/Root.tsx`) and read frame timings and
thread CPU from `dumpsys gfxinfo` and `/proc` (`apps/example/scripts/frames.mjs`).
docs/running.md lists the manual checks.

## Testing an app

`@vipierozan99/solid-native-testing` packages L1 for apps: a Vitest plugin and a Testing Library API. New apps
from `create-solid-native` have it set up, with one test (`test/App.test.tsx`) and `pnpm test`. For a fuller app's tests, see the example's: `apps/example/test/todo.test.tsx` (typing and submitting, the field cleared a task later, a checkbox, filter tabs, deleting a row, by role and label) and `App.test.tsx` (presses, a held press and a long press under fake timers, an async page load).

```ts
// vitest.config.mts
import { defineConfig } from "vitest/config";
import { solidNative } from "@vipierozan99/solid-native-testing/vitest";

export default defineConfig({
  plugins: [solidNative({ diagnostics: "fail" })],
  test: { include: ["test/**/*.test.{ts,tsx}"] },
});
```

```tsx
import { expect, it } from "vitest";
import { fireEvent, render, screen } from "@vipierozan99/solid-native-testing";

it("counts taps", () => {
  render(() => <App />);
  fireEvent.press(screen.getByText("Tapped 0 times"));
  expect(screen.getByTestId("count").text).toBe("Tapped 1 times");
});
```

The plugin:

- Compiles JSX as Metro does, for the app's files and the Solid Native packages wherever
  they're installed (the packages ship TypeScript sources).
- Stubs React Native's modules that can't load in Node (the renderer's
  `src/testing/react-native/`), and strips Flow from the RN style converters that run as they are.
- Loads `@vipierozan99/solid-native-core` and `@vipierozan99/solid-native-animated` without their
  native bridges: react-native-worklets can't load in Node. `render` always installs core's
  UI-thread layer in the test (`installTestUILayer` from `@vipierozan99/solid-native-core/ui/testing`:
  a `TextInput`'s controller and `on<Event>UI` handlers run on it), and with animated, its UI
  graph on top (`installTestUIThread`).
- Loads `@vipierozan99/solid-native-skia` without its native setup: a test installs its fake,
  `installFakeSkia()` from `@vipierozan99/solid-native-skia/testing` (skia.md, "Testing").
- Adds a setup file: a fake gesture handler module, and cleanup after each test.
- With `diagnostics: "fail"`, fails a test that raises a dev diagnostic (diagnostics.md): a
  Solid warning such as `STRICT_READ_UNTRACKED`, or one of Solid Native's `SN_` codes. Advisory
  ones (`info`) don't count. A test that warns on purpose says so first:
  `allowDiagnostics("SN_INVALID_COLOR")`, or `allowDiagnostics()` for any. The default, `"off"`,
  only collects them. New apps and this repo use `"fail"`.

The API, after React Native Testing Library:

| | |
| --- | --- |
| `render(() => <App />, { layout?, wrapper? })` | Renders on a fresh fake Fabric and commits. Every view gets a layout (100 × 40 by default): a press checks the finger is inside the view. Those sizes are made up, so `SN_SMALL_TOUCH_TARGET` stays off until the test gives sizes (`layout`, or `fireEvent.layout`). `wrapper` is a component around the app, as RN Testing Library's: the providers the app's root has, for a test of one screen. Returns the queries, `unmount`, `toJSON`, `debug()` (prints the screen as JSX, with the names apps write: `<View>`, `<Text>`, `<Switch …>`, a TextInput with what's in it as `value`, colors as `#rrggbb` (`#rrggbbaa` when not opaque) rather than native's integers; a failed `getBy` shows the same, and so does `toJSON` for a snapshot). |
| `screen` | The queries, over the last render. |
| `renderHook(primitive, { wrapper })` | RN Testing Library's: runs a primitive in a rendered component (for one that reads a context, or `safeAreaInsets()`), `result.current` is what it returned. One that needs no tree takes `createRoot` ("Testing an app"). |
| `within(el)` | The queries, over `el` and the views inside it: one row of a list, a dialog. `within(screen.getByTestId("row-2")).getByRole("button", { name: "Delete" })`. |
| `getBy…`, `getAllBy…`, `queryBy…`, `queryAllBy…`, `findBy…`, `findAllBy…` | By `TestId`, `Text` (a text's whole content, nested texts included; not a TextInput's, which `DisplayValue` finds; a string or a RegExp; as RN Testing Library's, trimmed and with whitespace collapsed, and `{ exact: false }` matches a substring in any case, `{ normalizer }` compares it otherwise), `PlaceholderText`, `DisplayValue` (an input's text, typed or written by the app), `LabelText` (`accessibilityLabel`), `HintText` (`accessibilityHint`), `Role`: each with all six, as RN Testing Library. `getBy` throws on none or several; `queryBy` returns null; `findBy` waits (`{ timeout, interval }` with the query's options, or in a third argument as RN Testing Library's). Hidden views (`display: "none"`, `aria-hidden` and the like, by themselves or an ancestor) are left out, as RN Testing Library leaves them out: a `List`'s recycled rows stay mounted and hidden, with their testIDs. So are screens the user can't see: a stack's screen covered by a later one (react-native-screens detaches it), a tab that isn't selected; and while a `Modal` is open, everything outside it (its window is over the app's: TalkBack reads only it, and `fireEvent.press` on a view behind it doesn't reach the view, as a touch doesn't). `{ includeHiddenElements: true }` includes them. |
| `getByRole(role, { name, disabled, selected, checked, busy, expanded, value })` | As RN Testing Library's: views a screen reader reads (`accessible` ones, texts, inputs, switches) with that `role` or `accessibilityRole`, not hidden (`aria-hidden`, `display: "none"`; `includeHiddenElements` for those). `name` is the label, the views in `aria-labelledby`, else the text inside: `getByRole("button", { name: "Save" })`. |
| `TestElement` | What queries return: `type` (`RCTView`, `RCTText`, …), `props` (as native has them: style flattened in, and what the UI thread set on top), `text` (a TextInput's is its text as native has it: what it started with, what was typed, what a controller or `setText` wrote), `children`, `parent`, `mounted`. Read when asked, so an element stays current as the app updates. |
| `fireEvent.press(el)` | A tap on the element or the pressable around it (a Text in a Pressable): through the gesture handler, as on device. A tap on a TextInput focuses it (`onFocus`), an editable one. A view under `pointerEvents: "none"`, or inside a `"box-only"` one, isn't pressed, as native's hit test misses it. The finger's touch events (`onTouchStart`, `onTouchEnd`) bubble around the gesture's, so a ScrollView's `keyboardShouldPersistTaps` acts as on device: by default, with the keyboard up, the tap only hides it (a task later: await it). An `onPress` that unmounts its own Pressable (Dismiss, Close) works: the handler gets nothing more, as on device. On a `Switch`, a press toggles it (`onValueChange` with the new value), unless it's disabled. `await fireEvent.longPress(el, ms)` holds it `ms` (600 by default, past RN's 500 ms): for a Pressable with a longer `delayLongPress`, pass more, or it's a press, as on device. `fireEvent.pressIn(el)` holds a finger down (`onPressIn`, the `pressed` state); `await fireEvent.pressOut(el)` then lets it go without a press (`onPressOut` once RN's 130 ms minimum has passed, no `onPress`); `fireEvent(el, "pressIn")` and `"pressOut"` do the same. |
| `fireEvent.pan(el, { x, y }, { steps, velocity })` | A drag on the pan gesture at or around the element (a swipeable row, a card): down, `steps` moves (default 5), up with `velocity` (default: the distance over 100 ms). Its callbacks run as on device, worklets on the test's UI thread. |
| `fireEvent.changeText(el, text)`, `submitEditing(el)`, `clear(el)` | A TextInput's events: the whole new text at once (a paste, autofill). An `editable={false}` input takes no typing (nor `type`'s). `maxLength` keeps what fits, as Android's filter does. |
| `fireEvent.type(el, text, { skipBlur, submitEditing })` | Typing key by key at the end of the input, as RN Testing Library's `userEvent.type`: focus, then each key's `onKeyPress` and change, each through the input's controller (a `mask` formats as the user types), then `onEndEditing` and blur. `"\b"` is Backspace; `"\n"` is the return key, by `submitBehavior` as on Android: a single-line input submits and loses focus (the rest of the keys go nowhere), `"submit"` keeps it, a multiline one gets a new line. `submitEditing` presses the submit key after the text (`onSubmitEditing`), then blurs. |
| `userEvent.setup()` | RN Testing Library's `userEvent`, for tests written against it: `press`, `longPress(el, { duration })`, `type`, `clear`, `paste` (one change at the end), `scrollTo(el, { y })`. Async, as RNTL's; they are `fireEvent`'s helpers. |
| `fireEvent.scroll(el, y)`, `layout(el, { width, height })` | `onScroll`, `onLayout`. |
| `fireEvent(el, "focus", payload)` | Any native event, by name (`topFocus`). As RN Testing Library, an event the view has no handler for goes to the nearest view around it with one: `fireEvent(scrollView, "refresh")` reaches its `RefreshControl`. An `Image` doesn't load by itself, as in RN Testing Library: `fireEvent(image, "load", { source: { uri, width, height } })` or `fireEvent(image, "error", { error: "404" })` sends what native would. RN Testing Library's calls work as written: `"press"`, `"longPress"` (await it), `"changeText", text` and a Switch's `"valueChange", value` go through the helpers above, and a `{ nativeEvent }` payload is unwrapped. |
| `waitFor(check, { timeout, interval })` | Retries until `check` stops throwing. With Vitest's fake timers on, it advances them instead of sleeping. The UI thread's time passes with it, so animations run and an `exiting` view leaves (it stays on the screen while it animates out, as on device). What the UI thread sends JS (a worklet gesture's result: a `BottomSheet`'s `onChange` after a drag, a `toJS` value) comes a task later, as on device: `await waitFor(() => expect(onChange).toHaveBeenCalledWith(1))`, not `act`. So does a TextInput's `setText` (it runs on the UI thread): an input cleared in `onSubmitEditing` is `""` after `await waitFor(() => expect(input).toHaveDisplayValue(""))`. Works without `render` too (a store's async load). |
| Matchers | RN Testing Library's, on what queries return: `toBeOnTheScreen`, `toBeVisible` (not hidden, not `opacity: 0`, itself or around it), `toHaveTextContent(text, { exact })` (a TextInput's text too), `toBeDisabled`/`toBeEnabled` (its own or an ancestor's `disabled`: a Pressable's text), `toBeChecked` (a Switch that's on, `checked`), `toBeSelected`, `toHaveStyle` (colors compared after processing), `toHaveProp(name, value?)`, `toHaveAccessibleName`, `toHaveDisplayValue` (a TextInput's text), `toContainElement`, `toBeEmptyElement`, `toBeExpanded`/`toBeCollapsed`, `toBeBusy`, `toBePartiallyChecked`, `toHaveAccessibilityValue({ now, min, max, text })`. The setup file adds them; with `setup: false`, `expect.extend(matchers)`. |
| `cleanup()` | Unmounts every render; the plugin's setup runs it after each test. |
| `allowDiagnostics(...codes)` | With `diagnostics: "fail"`: this test may raise these codes (none given: any). |
| `act(work)` | Runs `work` and commits: for changes made from the test itself (setting a signal). Events already do it. Without `render`, runs it and flushes. `await act(async () => …)` commits again once it's done, for what it wrote after an `await`. |
| `getUIThread()` | Animated's test UI thread for the render: `advance(ms)` lets time pass a frame every 16 ms, `frames()` runs animations to their end, `applied` has every batch they set. What the UI thread set shows in an element's `props` (and `toHaveStyle`), over what JS committed, as on screen. |
| `native` | Fakes of RN's imperative APIs from core, put back as a fresh app has them after each test. What the app asked: `alerts`, `openedURLs`, `toasts`, `vibrations`, `shared`, `requestedPermissions`, `prefetchedImages`. What native sends, committed like an event: `pressAlertButton(text)`, `dismissAlert()`, `pressBack()` (an open `Modal`'s `onRequestClose` first, as its window takes Back), `pressTab(testIDOrTitle)` (a native tab bar item: the bar isn't in the tree; `getByText` on a tab's or a header's title says so), `openURL(url)` (another app opens a link), `setAppState`, `setDimensions({ window: { width: 800, height: 400 } })` (merged into the current metrics), `setColorScheme`, `setSafeAreaInsets({ top })` (every `SafeAreaProvider` gets them, and one mounted later starts with them; zero until set), `showKeyboard(height)`/`hideKeyboard()` (core's `Keyboard` and `KeyboardAvoidingView`, animated's `keyboardHeight()` under a `KeyboardProvider`; down again after each test). What native shows: `statusBar` (`{ barStyle, hidden }` as the app's `StatusBar`s and `StatusBar.setBarStyle` last set it; set after the task, so `waitFor` it). What native answers: `linking.initialURL`, `linking.canOpen`, `permissions[name]` (granted unless set), `setImageSize(uri, width, height)` for `Image.getSize` (an image without a size fails to load; prefetched ones are cached for `Image.queryCache`). A TextInput's `focus()` and `blur()` (its handle's, `Keyboard.dismiss()`) are answered as native does, after the task that asked: `onFocus`; `onEndEditing` then `onBlur`, and the keyboard goes down. A `Modal` gets `onShow` once it's mounted, as native sends it when its window comes up. `Platform` is Android. `vi.spyOn(Alert, "alert")` works too. Code that imports them from `react-native` (as libraries do) gets the same fakes; `NativeModules` is empty and `TurboModuleRegistry.get` finds nothing (mock a module that needs one with `vi.mock`); `NativeEventEmitter`'s events come from `DeviceEventEmitter.emit`. |

**No `rerender`.** RN Testing Library's `rerender(<App prop={2} />)` gives a React component
new props and keeps its state. A Solid component runs once, and its props are reactive: render it
with a signal and set it, `const [id, setId] = createSignal(1); render(() => <Profile id={id()} />);
act(() => setId(2));`. The component keeps its state, and what reads `props.id` updates.

**State without a screen.** Logic made of signals (a store with `add`, `toggle`) can be tested
without `render`. Create it in a root and write to it from outside the root: Solid 2 doesn't
allow writes inside an owned scope (a component's or a root's body), and says so with
`REACTIVE_WRITE_IN_OWNED_SCOPE`. Writes are batched: read the result after `flush()`.

```ts
import { createRoot, flush } from "solid-js";

it("toggles a todo", () => {
  const todos = createRoot(() => createTodos(memoryStorage)); // created in the root
  todos.add("Milk"); // written outside it
  flush();
  expect(todos.activeCount()).toBe(1);
});
```

**Alerts, links, Back.** Core's `Alert`, `Linking`, `AppState`, `BackHandler` and the rest run on
fakes in tests (the renderer's `src/testing/react-native/`); `native` drives them:

```tsx
it("asks before deleting", () => {
  render(() => <TodoRow todo={milk} />);
  fireEvent.press(screen.getByText("Delete"));
  expect(native.alerts[0].title).toBe("Delete Milk?");
  native.pressAlertButton("Delete");
  expect(screen.queryByText("Milk")).toBeNull();
});
```

What it doesn't do: layout (views don't size themselves; give sizes with `fireEvent.layout`),
native views' own behavior (a ScrollView doesn't scroll by itself), and pixels. Those need the
emulator (L3).

## L3: scenario tests

```bash
pnpm --filter solid-native-example start            # Metro; keep it running
pnpm --filter solid-native-example android          # the debug build, installed once
pnpm test:e2e                                       # vitest.e2e.config.ts
```

Each `app.open()` restarts the app, so tests don't share state; a test takes about 5 s, most of it
the app starting. Tests run one at a time.

```
  HOST (node)                                       EMULATOR (debug build, Metro attached)
 ┌───────────────────────────────┐                 ┌─────────────────────────────────────────┐
 │ apps/example/e2e/*.e2e.ts     │                 │  example app                            │
 │   await app.open("stack")     │   CDP over      │  ┌───────────────────────────────────┐  │
 │   await app.tap("msg-1")      │   the inspector │  │ test agent (JS, dev builds only)  │  │
 │   expect(await app.query(     │ ──────────────► │  │  queryAll, idle, inputs, probe    │  │
 │     "ball")).toMatchObject()  │   proxy         │  └──────────────┬────────────────────┘  │
 │   await app.screenshot()      │ ◄────────────── │                 │ reads                 │
 └──────┬────────────────────────┘                 │  Solid ─ renderer ─ Fabric (C++)        │
        │ adb: am start, input, screencap, logcat  │                  └─ mount pipeline,     │
        └─────────────────────────────────────────►│                     LayoutAnimator      │
                                                   │  Android views ── pixels                │
                                                   └─────────────────────────────────────────┘
```

- **The agent**, `packages/renderer/src/test-agent.ts`, installed in dev builds as
  `__SOLID_NATIVE_TEST__` (release builds don't include it): `queryAll`, `busy`, `inputs`,
  `idle`, `probe`, and `diagnostics` (Solid's and Solid Native's dev diagnostics since the last
  take, which `app.diagnostics()` returns). Packages register what makes the app busy with
  `addIdleCheck` and what tests can read with `addTestProbe` (animated: `layoutTransitions`, the
  animator's counters, and `layoutTrace`).
- **The driver**, `apps/example/e2e/driver/` (`app.ts`, `adb.ts`, `cdp.ts`, `trace.ts`,
  `global-setup.ts`, `image.ts`, `snapshots.ts`). Its `app` object has `open`,
  `openURL`/`sendURL`, `idle`, `queryAll`/`query`/`waitFor`, `tap`/`tapAt`, `swipe`, `back`,
  `headerBack`, `reveal`, `probe`, `busy`, `startTrace`/`takeTrace`, `screenshot`/`snapshot`, and
  `expectImage`. It lives in the example app, not a package, until a second app needs it.
- **The runner**: Vitest with its own config, `vitest.e2e.config.ts`, so `pnpm test` doesn't pick
  the e2e tests up.

### Channel

The driver connects to the dev server's inspector proxy as a debugger, calls the agent with
`Runtime.evaluate`, and gets answers that take time (`idle()`) through a binding it adds with
`Runtime.addBinding`: Hermes ignores `evaluate`'s `awaitPromise`. Bindings work without
`Runtime.enable`. The proxy refuses a debugger without an `Origin` header naming the dev server
(401), so the driver sends one. The proxy lists the app with `supportsMultipleDebuggers: true`, so
a run doesn't disconnect an open Chrome DevTools. The agent's API doesn't depend on the channel.

### Waiting: `idle()`

The app is idle when nothing is busy for two frames in a row:

- the renderer has no commit scheduled (one commit per task, docs/architecture.md §9.2);
- `animations`: no animated value running;
- `layout transitions`: the animator's `animating` and `reflowing` counters are 0 and no shared
  flight waits for its screen;
- `screen transition`: no stack screen a push or pop brought to the top is still waiting for its
  `onAppear` (react-native-screens sends it when the fragment's transition ends);
- `tab selection`: no tab selection JS asked for is still pending.

`idle()` resolves then, or rejects after a timeout naming what stayed busy. `tap` and `back` wait
for idle afterwards unless passed `{ wait: false }` (to check a transition mid-flight). A
scenario with something that never stops (the Transitions demo's config tab) passes
`ignore: ["animations"]` to `open`, `idle` and the input actions.

An input sent over adb takes a few frames to reach JS, and until then the app looks idle. So the
agent counts inputs (touches, gesture state changes, the header's back arrow, a tab selection,
a TextInput's change, focus, blur, key press and submit, and `hardwareBackPress`); the driver reads the count
before sending one, and `idle` first waits for the count to pass it.

Timers aren't a busy condition: a screen that loads after a delay is idle meanwhile. Tests wait for
what they expect with `waitFor`.

The animator's conditions come from its counters, not its containers, so its internals can change
without breaking the tests. If the counters can't express a condition, add a counter; don't expose
the state itself.

### Queries

`app.query(testID)` returns the node's name, style, box, testID and the props the renderer last
committed. `app.queryAll(testID)` returns every match: views kept alive in the overlay during a
flight count, and tests about them need to see both copies. That's the committed state on the JS
side. What native draws comes from the trace and from pixels.

### Trace

What native drew, recorded by the LayoutAnimator and the mount pipeline while a test asks
(SolidUI's `setLayoutTrace`/`takeLayoutTrace`; off, it costs a branch per step), and taken in one
call after the fact:

- `start`: a flight's kind (frame, morph, crossfade), what drives it (clock, progress, its
  screen), whether it's shared and lifted, its crossfade partner and whether that's kept.
- `frame`: every step, its rect and the props a flight sets (opacity, transform, typed and raw),
  and its partner's.
- `end`: whether it landed, with the props it lands with; a partner's end too.
- `overlay`: the overlay's children bottom to top whenever they change, with which are copies of
  kept views.

Prefer the trace to pixels where it can answer: it's exact and doesn't depend on the emulator's
speed.

```ts
test("push: the avatar crossfades in over the inbox's", async () => {
  await app.startTrace();
  await app.tap("open-message-1");
  const trace = await app.takeTrace();
  const start = only(trace.starts(message));
  expect(start).toMatchObject({ kind: "crossfade", shared: true, partner: { tag: inbox, kept: false } });
  expect(Trace.views(trace.overlays()[0]!)).toEqual([inbox, message]);
});
```

### Input

Through adb, so native touch handling and the gesture handlers run for real: `input tap`,
`input swipe` (a long press is a swipe that doesn't move), `input motionevent DOWN|MOVE|UP`,
`input keyevent 4` for Back. Calling a handler from JS instead would skip what most needs testing.

- `app.tap(testID)` taps the center of the view's box, converted from dp to pixels.
- `app.swipe(x, y, dx, dy, duration)` drags a finger, in dp.
- `app.reveal(testID)` scrolls a view on screen with swipes and waits for the momentum to end
  (`idle()` doesn't track it).
- `app.headerBack(testID)` taps a native header's back arrow, found by geometry: the 56 dp toolbar
  right above the screen content that holds the view.

### Pixels

`app.screenshot()` is `adb exec-out screencap -p`, on the order of 100 ms, so it's for the settled
state. For frames during a transition, use `adb shell screenrecord` and extract frames with ffmpeg.

- `app.screenshot()` gives an `Image` in device pixels (RGBA; a small PNG codec on `node:zlib`).
  `app.snapshot(testID)` crops it to the view's rect; `app.toPixels(rect)` converts a dp rect.
  `Image` has `pixel`, `crop`, `count(color)` and `boundsOf(color)`.
- `expectImage(image, name)` compares with `apps/example/e2e/images/<name>.png`: a pixel differs
  when a channel is off by more than 16, and at most 0.2% may differ. With no stored image, or
  `E2E_UPDATE_IMAGES=1`, it stores it and passes (check it in after looking at it). A mismatch
  writes the actual image and a diff (differing pixels red, the rest dimmed) to
  `apps/example/e2e/.output/` (git-ignored) and names both in the failure.

### Scenarios and tests

Tests open the example's screens with `--es screen` and `--es scenario`, as the bench does. A test
that needs a setup no demo has adds a scenario to the example app rather than building views from
the test, so scenarios stay something a person can open by hand.

`apps/example/e2e/*.e2e.ts` cover the stack (and its methods, `stack-api`), tabs, drawer, header,
deep links and the playground's menu (`navigation`), lists, keyboard and focus, refs, layout read
from JS, TextInput, core's components, the todo app, the kit, SVG, Skia, freezing hidden screens,
dev diagnostics and transitions. Among them:

- `stack.e2e.ts`: the stack demo's push and pop of message 1: the crossfade's order (the
  counterpart stays opaque until the last fifth), the z-order in the overlay, every prop a flight
  set put back on landing (`transform: null` sent), the overlay empty afterwards, avatar 1 drawn
  once where it lays out, and the inbox's row matching a stored image after a round trip.
- `transitions.e2e.ts` opens each tab of the Transitions demo with `--es scenario <tab>:manual`
  (the tab without its timer): list (added, removed and swapped rows), accordion (frame,
  position and reflow modes), shared (morph into the detail and back), presence (popLayout,
  sync, wait), interactive (a drag's progress), config (a transition's config survives native's
  own changes to the view, docs/transitions.md decisions 25 and 26), keyframes.
- `navigation.e2e.ts`: every demo in `DEMOS` opens from the menu and leads back to it, by the
  header's arrow or by Back.
- `diagnostics.e2e.ts`: each mistake in `DiagnosticsDemo.tsx`
  (`--es screen diagnostics --es scenario <name>`) raises its code at its JSX's line, the same
  things done right raise none, a warning reaches logcat (an advisory one at info level) and
  nothing is drawn over the app, and no playground demo warns when opened (docs/diagnostics.md).

### Devices

One emulator or device attached, or `ANDROID_SERIAL` set. Two runs on one device interfere, so a
run takes a lock file for the serial in the OS temp folder and fails at once if it's held.

The keyboard tests need Gboard's soft keyboard. An emulator with a hardware keyboard
(`hw.keyboard=yes`, the default AVD) can put Gboard into its physical-keyboard mode, where a
focused input shows only a floating toolbar and the keyboard's height stays 0. To fix it:
`adb shell pm clear com.google.android.inputmethod.latin`, then focus an input once by hand.

## Not built yet

- **A CI emulator job.** The plan: a job on `ubuntu-latest` (KVM is available) with an x86_64
  emulator (`reactivecircus/android-emulator-runner`), a debug build and Metro in the background,
  running `pnpm test:e2e` and `pnpm test:cpp --device`, on pull requests and pushes to main.
  Whether stored images need one set per GPU mode (host GPU versus SwiftShader) or a looser
  tolerance is open; on one emulator (API 36, host GPU) runs match within the default.
- **Black-box flows** (Maestro or similar), for smoke tests ("the app starts, each demo opens,
  Back works"). L3 covers that and sees the app's state, so none are set up. `testID` reaches the
  accessibility tree as the Android resource id, which Maestro's `id:` matches. Detox's idle
  detection assumes React's internals; Espresso, UiAutomator and Appium give less than L3 for
  more setup.

## iOS

Not built (CLAUDE.md). What carries over and what doesn't:

- **The agent, the CDP channel, the animator's counters and trace**: platform-neutral (Hermes, the
  inspector proxy, C++).
- **Launching, screenshots, logs**: `xcrun simctl launch` (launch arguments instead of `--es`
  extras; the app's root needs to read both), `xcrun simctl io booted screenshot`,
  `xcrun simctl spawn booted log stream`, `xcrun simctl io booted recordVideo`.
- **Input is the gap.** The simulator has no `adb shell input`. Real touches need XCUITest, `idb`
  or Maestro (which drives XCUITest), so the driver needs an iOS input backend from one of those.
  Injecting touches from inside the app would skip UIKit's touch delivery, the thing worth testing.
- **CI**: needs a macOS runner.
