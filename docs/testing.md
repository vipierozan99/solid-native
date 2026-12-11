# Testing

How Solid Native is tested: unit tests for apps (`@vipierozan99/solid-native-testing`), the repo's
JS and C++ unit tests, and scenario tests that run the example app on an Android emulator.

## Layers

| Layer | What it exercises | Catches | Command |
|---|---|---|---|
| L1, JS units | Every package's `test/` and the template's, on a fake Fabric in Node | Logic, rendering, events, what's committed | `pnpm test` |
| L2, C++ units | The mount pipeline's rewrites (`rewrites_test.cpp`), randomized seeds, UBSan | Native ordering bugs, undefined behavior | `pnpm test:cpp` |
| L3, scenario tests | The real app on an emulator: Fabric, LayoutAnimator, Android views | Layout, animation, native views, pixels | `pnpm test:e2e` |

L1 and L2 run in CI; L3 needs an emulator.

**L1.** Vitest with the same plugin apps use ("Testing an app"). Native is
`packages/renderer/src/testing/fake-fabric.ts`: an in-memory `nativeFabricUIManager` that enforces
Fabric's rules (committed nodes are sealed, clones merge props, `completeRoot` replaces the tree)
and counts calls. RN modules that can't load in Node are stubs in
`packages/renderer/src/testing/react-native/`.

**L2.** `scripts/test-cpp.sh` builds `packages/*/cpp/test/*_test.cpp` and runs each under UBSan.
The tests use no RN or Android types, so they run on the host (on Linux x86_64 with the NDK's
clang); `--device` runs them on the connected device over adb.

Benchmarks aren't tests: `pnpm bench` and friends launch screens with `am start --es screen …`
and read frame timings from `dumpsys gfxinfo` (docs/benchmark.md). docs/running.md lists the
manual checks.

## Testing an app

`@vipierozan99/solid-native-testing` is L1 for apps: a Vitest plugin and a Testing Library API
modeled on React Native Testing Library. Apps from `create-solid-native` have it set up, with
`test/App.test.tsx` and `pnpm test`. Fuller examples: `apps/example/test/todo.test.tsx` (typing,
checkboxes, filters, deleting a row) and `App.test.tsx` (long presses under fake timers, an async
load).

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

The plugin compiles JSX as Metro does (the app's files and the Solid Native packages, which ship
TypeScript), stubs RN modules that can't load in Node, and loads core, animated and skia without
their native sides. `render` installs a fake UI thread, so a TextInput's controller,
`on<Event>UI` handlers and UI values run in the test. Skia needs `installFakeSkia()` from
`@vipierozan99/solid-native-skia/testing` (skia.md, "Testing"). A setup file adds a fake gesture
handler module, the matchers, and cleanup after each test.

With `diagnostics: "fail"` (new apps and this repo use it), a test fails if it raises a dev
diagnostic (diagnostics.md): a Solid warning such as `STRICT_READ_UNTRACKED` or an `SN_` code.
Advisory ones don't count. A test that warns on purpose calls `allowDiagnostics("SN_INVALID_COLOR")`
first (no codes: any). The default, `"off"`, only collects them.

### The API

Names and options follow React Native Testing Library; the API reference has the signatures. What
differs, and what to know:

| | |
| --- | --- |
| `render(() => <App />, { layout?, wrapper? })` | Renders on a fresh fake Fabric and commits. Returns the queries, `unmount`, `toJSON` and `debug()`, which prints the screen as JSX (`<View>`, a TextInput's text as `value`, colors as `#rrggbb`); a failed `getBy` prints the same. Every view gets a made-up 100 × 40 layout so presses land; `SN_SMALL_TOUCH_TARGET` stays off until the test gives real sizes (`layout`, `fireEvent.layout`). `wrapper` adds the root's providers around one screen. |
| `screen`, `within(el)` | The queries over the last render, or over `el` and its descendants: `within(screen.getByTestId("row-2")).getByRole("button", { name: "Delete" })`. |
| `renderHook(primitive, { wrapper })` | Runs a primitive inside a component (one that reads a context, or `safeAreaInsets()`); `result.current` is what it returned. |
| Queries | `getBy…`/`getAllBy…`/`queryBy…`/`queryAllBy…`/`findBy…`/`findAllBy…` by `TestId`, `Text` (whole content, nested texts included, whitespace collapsed; `{ exact: false }` for a substring), `PlaceholderText`, `DisplayValue` (a TextInput's text: `Text` doesn't match inputs), `LabelText`, `HintText`, `Role` (`getByRole("button", { name: "Save" })`, the name being the label or the text inside). **Hidden views are left out**: `display: "none"`, `aria-hidden`, a `List`'s recycled rows, a stack screen covered by another, an unselected tab, and everything behind an open `Modal`. `{ includeHiddenElements: true }` includes them. |
| `TestElement` | What queries return: `type` (`RCTView`, …), `props` as native has them (style flattened, plus what the UI thread set), `text` (a TextInput's current text), `children`, `parent`, `mounted`. Read live, so an element stays current. |
| `fireEvent.press(el)` | A tap through the gesture handler, as on device: it reaches the pressable around a Text, misses views under `pointerEvents: "none"`, focuses a TextInput, toggles a `Switch`. With the keyboard up, a ScrollView's `keyboardShouldPersistTaps` applies: by default the tap only hides the keyboard. `await fireEvent.longPress(el, ms)` holds 600 ms by default (pass more for a longer `delayLongPress`). `pressIn` and `await pressOut` hold and release without a press. |
| `fireEvent.pan(el, { x, y }, { steps, velocity })` | A drag on the pan gesture at or around the element; worklet callbacks run on the test's UI thread. |
| `fireEvent.changeText(el, text)` | The whole text at once (a paste). `editable={false}` and `maxLength` apply. Also `submitEditing(el)`, `clear(el)`. |
| `fireEvent.type(el, text, { skipBlur, submitEditing })` | Key by key at the end: focus, then each key's `onKeyPress` and change through the controller (a `mask` formats as you type), then blur. `"\b"` is Backspace; `"\n"` is the return key, by `submitBehavior`: a single-line input submits and blurs (later keys go nowhere). |
| `userEvent.setup()` | RNTL's `userEvent` (`press`, `longPress`, `type`, `clear`, `paste`, `scrollTo`), async, on top of `fireEvent`. |
| `fireEvent(el, "focus", payload)` | Any native event by name. Bubbles to the nearest view with a handler: `fireEvent(scrollView, "refresh")` reaches its `RefreshControl`. An `Image` doesn't load by itself: send `"load"` or `"error"`. Also `fireEvent.scroll(el, y)`, `fireEvent.layout(el, { width, height })`. |
| `waitFor(check, { timeout, interval })` | Retries until `check` passes; with fake timers on, advances them instead of sleeping, and the UI thread's time with them (animations run, an `exiting` view leaves). **What the UI thread sends JS arrives a task later**, as on device: a `BottomSheet`'s `onChange` after a drag, a `setText` (an input cleared in `onSubmitEditing`). Await those with `waitFor`, not `act`. |
| `state(testID, { index, component })` | From `render`'s result: the state of the component around that view, by name, as L3's `app.state` ("App state", below, including when to use it), synchronous. `get(name)`, `set(name, value)` (commits), `values()`, `dump()`. |
| `act(work)` | Runs `work` and commits, for changes made from the test (setting a signal). Events already do it. `await act(async () => …)` commits again after the awaited work. |
| Matchers | RNTL's: `toBeOnTheScreen`, `toBeVisible`, `toHaveTextContent`, `toHaveDisplayValue`, `toBeDisabled` (its own or an ancestor's `disabled`), `toBeChecked`, `toHaveStyle` (colors compared processed), `toHaveProp`, `toHaveAccessibleName`, and the rest of RNTL's set. |
| `getUIThread()` | The test UI thread: `advance(ms)` runs frames, `frames()` runs animations to their end. What it set shows in `props` and `toHaveStyle`. |
| `native` | Fakes of RN's imperative APIs, reset after each test. Records what the app asked (`alerts`, `openedURLs`, `toasts`, `vibrations`, `requestedPermissions`, …), sends what native would (`pressAlertButton(text)`, `pressBack()`, `pressTab(testIDOrTitle)`, `openURL(url)`, `setAppState`, `setDimensions`, `setColorScheme`, `setSafeAreaInsets({ top })`, `showKeyboard(height)`), and sets what native answers (`linking.initialURL`, `permissions[name]`, `setImageSize(uri, w, h)`). `focus()`/`blur()` are answered after the task that asked, as on device. Libraries that import from `react-native` get the same fakes; `NativeModules` is empty (mock a module with `vi.mock`). |

**No `rerender`.** A Solid component runs once and its props are reactive, so render it with a
signal and set the signal; the component keeps its state:

```tsx
const [id, setId] = createSignal(1);
render(() => <Profile id={id()} />);
act(() => setId(2));
```

**State without a screen.** Logic made of signals (a store with `add`, `toggle`) can be tested
without `render`. Create it in a root and write to it from outside: Solid 2 forbids writes inside
an owned scope (`REACTIVE_WRITE_IN_OWNED_SCOPE`). Writes are batched: read after `flush()`.

```ts
import { createRoot, flush } from "solid-js";

it("adds a todo", () => {
  const todos = createRoot(() => createTodos(memoryStorage)); // created in the root
  todos.add("Milk"); // written outside it
  flush();
  expect(todos.activeCount()).toBe(1);
});
```

**Alerts, links, Back.** Driven through `native`:

```tsx
it("asks before deleting", () => {
  render(() => <TodoRow todo={milk} />);
  fireEvent.press(screen.getByText("Delete"));
  expect(native.alerts[0].title).toBe("Delete Milk?");
  native.pressAlertButton("Delete");
  expect(screen.queryByText("Milk")).toBeNull();
});
```

**What L1 can't check:** layout (views don't size themselves; give sizes with
`fireEvent.layout`), native views' own behavior (a ScrollView doesn't scroll by itself), and
pixels. Those need L3.

## L3: scenario tests

```bash
pnpm --filter solid-native-example start            # Metro; keep it running
pnpm --filter solid-native-example android          # the debug build, installed once
pnpm test:e2e                                       # vitest.e2e.config.ts
```

Each `app.open()` restarts the app, so tests share no state; a test takes about 5 s, mostly the
app starting. Tests run one at a time.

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

- **The agent** (`packages/renderer/src/test-agent.ts`, `__SOLID_NATIVE_TEST__`, dev builds only)
  answers queries, idleness, probes, the app's state by name ("App state") and the dev
  diagnostics raised since the last call (`app.diagnostics()`). Packages register busy conditions
  with `addIdleCheck` and readable state with `addTestProbe`.
- **The driver** (`apps/example/e2e/driver/`) is the `app` object: `open`, `openURL`, `idle`,
  `query`/`queryAll`/`waitFor`, `tap`, `swipe`, `back`, `headerBack`, `reveal`, `state`,
  `until`, `probe`, `keyboardShown`, `startTrace`/`takeTrace`, `screenshot`/`snapshot`,
  `expectImage`.
- **The channel**: the driver attaches to Metro's inspector proxy as a debugger, calls the agent
  with `Runtime.evaluate`, and gets async answers through `Runtime.addBinding` (Hermes ignores
  `awaitPromise`). It sends an `Origin` header (the proxy refuses a debugger without one) and
  doesn't disconnect an open Chrome DevTools.

### Waiting: `idle()`

The app is idle when nothing is busy for two frames in a row: no commit scheduled, no UI value
animating, no layout transition or shared flight running, no stack screen still appearing, no
tab selection pending. `idle()` rejects after a timeout naming what stayed busy. `tap` and `back`
wait for idle afterwards unless passed `{ wait: false }` (to check mid-transition); a screen that
never stops animating passes `ignore: ["animations"]`.

An adb input takes a few frames to reach JS, and until then the app looks idle. So the agent
counts inputs (touches, gestures, Back, tab selections, TextInput events) and `idle` first waits
for the count to move past the one read before sending.

**Gotchas.** Timers aren't busy: a screen that loads after a delay is idle meanwhile, so wait for
what you expect with `waitFor`. Scroll momentum isn't tracked: `app.reveal(testID)` scrolls a view
on screen and waits for it.

### What a test can read

- **Queries**: `app.query(testID)` gives the node's name, style, box and the props the renderer
  last committed; `queryAll` returns every match, including copies kept in the overlay during a
  flight. That's JS's committed state, not what native drew.
- **The trace**: what native drew, recorded by the LayoutAnimator and mount pipeline between
  `startTrace` and `takeTrace`: each flight's `start` (kind, shared, crossfade partner), every
  `frame` (rect and props), its `end`, and the `overlay`'s children. Exact and independent of the
  emulator's speed, so prefer it to pixels:

  ```ts
  test("push: the avatar crossfades in over the inbox's", async () => {
    await app.startTrace();
    await app.tap("open-message-1");
    const trace = await app.takeTrace();
    expect(only(trace.starts(message))).toMatchObject({ kind: "crossfade", shared: true, partner: { tag: inbox, kept: false } });
    expect(Trace.views(trace.overlays()[0]!)).toEqual([inbox, message]);
  });
  ```

- **Pixels**: `app.screenshot()` (`adb exec-out screencap`, about 100 ms, so for settled states)
  gives an RGBA `Image` with `pixel`, `crop`, `count(color)`, `boundsOf(color)`;
  `app.snapshot(testID)` crops to a view. `expectImage(image, name)` compares with
  `apps/example/e2e/images/<name>.png` (a channel off by more than 16 differs; up to 0.2% may
  differ). With no stored image, or `E2E_UPDATE_IMAGES=1`, it stores it and passes: look at it
  before checking it in. A mismatch writes the image and a diff to `apps/example/e2e/.output/`.

### App state

A test can read and set the app's signals, memos and stores by name. It's a way to get a screen
into a state, not a way to check it:

```ts
// 60 todos, a third of them done: sixty rounds of typing otherwise.
await app.state("todo-list").set("todos", Array.from({ length: 60 }, (_, i) => todo(`t${i}`, i % 3 === 0)));
await app.tap("clear-done");
expect((await app.query("active-count")).text).toBe("40 items left");
```

**When to use it.** Tests that read state are tied to the app's variable names, and they check
what the code holds, not what the user sees. So:

- **Arrange** through state when the UI can't get there in a few steps: a long list, a starting
  record, a server value the screen only receives.
- **Act** through input, always. A `set` skips the gesture handler, the List's recycling and the
  IME, which are what L3 is for.
- **Assert** on the screen: `query`, `waitFor`, `nativeText`, pixels. Read state only for what the
  screen doesn't show, such as an id the app generated (to find the row whose testID holds it).

If a screen already shows a value, a test that reads it as state instead gains nothing and gets
the coupling.

**Finding the state.** `app.state(testID)` finds the view, then the nearest component around it
that has state of its own, skipping Solid Native's and Solid's built-ins: a row's view inside
`<For>` belongs to its row component, and a layout component the view is passed into as children
(`<Section>`) is passed over when it has no state. `{ component: "TodoScreen" }` names the
component when a nearer one has state of its own; `{ index }` picks one of several views with that
testID; `app.state(null)` is the state made at a module's top level.

Names come from the babel preset, in dev builds, as Solid's Vite plugin gives them: the variable's
name, prefixed by the non-component function it's made in (`createTodos.todos`). `get` and `set`
take the full name, the part after the last dot (`todos`), or a path into a value
(`settings.theme`, `todos.0.title`). Only the app's own primitives are listed: Solid's and Solid
Native's internals aren't named.

- `set` writes a signal through Solid's devtools write, and a store through its own setter (a
  whole store is reconciled by `id`), then waits for idle. A memo or a projection can't be set:
  the error names what it reads.
- Values cross as JSON. Functions, UI values, class instances and getters come back as
  `"[function]"`, `"[UIValue]"`, `"[ClassName]"` and `"[getter]"`; an async memo still loading as
  `"[pending]"`.
- `values()` lists every node with its kind, value and source location; `dump()` prints them, with
  the components below that have state.
- `app.until(read, predicate)` polls any async read.

**Gotchas.**

- Renaming a variable breaks the tests that name it. A package that wants a stable name exposes a
  probe instead.
- A memo nothing reads shows the value from its last run.
- Persistent storage isn't reached. A `set` doesn't run the app's own setter (the todo app's
  `save`); the app's next write saves the seeded state too. `adb shell pm clear` resets storage.
- A store is named only when it's assigned to a variable (or given a literal `name`); others
  aren't listed.

At a terminal, it's the quickest way to see a screen's state while working on it. Against the app
as it's running (no restart; they take the device lock like a run):

```bash
pnpm e2e:state todo-list                         # the component's state
pnpm e2e:state todo-list get todos
pnpm e2e:state todo-list set filter '"done"'     # the value is JSON
pnpm e2e:state name --component TextInputDemo    # a component around the view, by name
pnpm e2e:state --top                             # module-level state
pnpm e2e:eval '__SOLID_NATIVE_TEST__.busy()'     # anything, for looking around
```

### Input

Real input through adb (`input tap`, `input swipe`, `input motionevent`, `keyevent 4` for Back),
so native touch handling and the gesture handlers run; calling a handler from JS would skip what
most needs testing. `app.tap(testID)` taps the view's center; `app.swipe(x, y, dx, dy, duration)`
drags in dp; `app.headerBack(testID)` taps the native header's arrow above the screen holding the
view.

### Scenarios

Tests open the example's screens with `--es screen` and `--es scenario`. A test that needs a setup
no demo has adds a scenario to the example app rather than building views from the test, so a
person can open it by hand. `apps/example/e2e/*.e2e.ts` cover navigation, lists, keyboard and
focus, TextInput, core's components, the todo app, SVG, Skia, freezing, dev diagnostics and
transitions (`transitions.e2e.ts` opens each tab of the Transitions demo with
`--es scenario <tab>:manual`, the tab without its timer).

### Devices

One emulator or device attached, or `ANDROID_SERIAL` set. A run takes a lock for the serial in the
OS temp folder and fails at once if another run holds it.

The keyboard tests need Gboard's soft keyboard. On an emulator with a hardware keyboard
(`hw.keyboard=yes`, the default AVD) Gboard can switch to its physical-keyboard mode, where the
keyboard's height stays 0. Fix: `adb shell pm clear com.google.android.inputmethod.latin`, then
focus an input once by hand.

## Not built yet

- **A CI emulator job**: `ubuntu-latest` with an x86_64 emulator
  (`reactivecircus/android-emulator-runner`), running `pnpm test:e2e` and `pnpm test:cpp --device`.
  Open: whether stored images need a set per GPU mode (host GPU versus SwiftShader).
- **Black-box flows** (Maestro or similar) for smoke tests. L3 covers them and sees the app's
  state, so none are set up. `testID` reaches Android as the resource id, which Maestro's `id:`
  matches. Detox's idle detection assumes React's internals.

## iOS

Not built (CLAUDE.md). The agent, CDP channel and the animator's trace are platform-neutral.
Launching, screenshots and logs map to `xcrun simctl` (launch arguments instead of `--es`
extras). **Input is the gap**: the simulator has no `adb shell input`, so the driver needs a
backend on XCUITest, `idb` or Maestro; injecting touches from inside the app would skip UIKit's
touch delivery, the thing worth testing. CI needs a macOS runner.
