# Plan: tests read and write the app's signals

From a conversation about what Claude Code (or a person) can reach inside the app on the emulator
(2026-12-10). The e2e tests (docs/testing.md, L3) set up state by tapping through the UI and read
it back by parsing text (`"2 left".split(" ")[0]`). This plan lets them, and anyone at a terminal,
read and set any signal in a dev build by name, through Solid 2's own devtools API, with nothing
added to the app.

**Status: built** (steps 1 to 6 below). docs/testing.md, "App state", describes it as it is;
this plan keeps the reasoning. Differences from the design, found while building:

- **Stores carry no name in a plain dev build.** Solid keeps a store's `name` only when its
  attribution engine is installed (`nameStore`), and a store's setter isn't reachable from the
  graph. So the naming pass also wraps each named store's call: `_snStore(createStore(…),
  "todos", loc)`, a per-module helper that hands the result to `__SOLID_NATIVE_STORE__` (the
  renderer's `state-access.ts`) when it's installed. That registry gives stores their names and
  their setters, so a whole-store write is `setter(reconcile(value, "id"))` (limit 2, below). A
  projection is registered without a setter and refuses writes.
- **Memos are children, not signals.** `getSignals` lists signals and store proxies; memos are
  owners under the component (`getChildren`), effects among them (told apart by `_type`).
- **Solid names unnamed nodes** `signal`, `computed`, `effect`. Without a `loc` those count as
  unnamed.
- **Values are read without running app code**: only data properties (a props object's getters
  would run the component), class instances as `"[Name]"`, depth capped.
- **"The component that rendered the view" isn't the nearest component.** Children passed to a
  layout component (`<Section>` in TextInputDemo) are created under it. The lookup takes the
  nearest component with named state, and `{ component }` names one.
- **Where it pays off.** `textinput.e2e.ts` converted to read signals instead of its "JS sees"
  labels: same results, same time (~189 s), 13 lines longer, and tied to variable names. Reading
  state is only worth it for arranging what the UI can't reach quickly (60 todos) and for what the
  screen doesn't show; assertions stay on the screen. testing.md says so; todo.e2e.ts follows it.
- **The CLIs load the TypeScript driver through Vite's `runnerImport`** (Node's type stripping
  doesn't do parameter properties), and attach with `App.attach()` instead of restarting the app.

## Why

What `todo.e2e.ts` does today, and what it costs:

- **The starting state is whatever the app hard-codes.** The tests rely on todo `b` existing and
  being active, from the array in `TodoApp.tsx`. Change the seed and they fail for no visible
  reason.
- **State is read by parsing the screen's text.** `Number(text.split(" ")[0])` checks the copy, not
  the store. The test can't tell which todo was added or where it went.
- **Without a shortcut, setup means tapping.** "The Done filter shows *No done todos.*" means
  deleting every done todo by tapping first. "Clear done with 60 items" isn't practical.
- **Looking around is slow.** To see a screen's state while working on the emulator, you read the
  source, then write a test or tap until you get there.

Probes (`addTestProbe`) already let packages expose state, but every app would have to write them.
Solid's dev build can reach the whole graph, so there's no need.

## What Solid's dev build gives us

Checked in solid-js 2.0.4, which every package pins exactly. Types in
`@solidjs/signals/dist/types/core/dev.d.ts`, code in `dist/dev-shared.js`.

- **`DEV` from `solid-js`** (dev builds only, `undefined` in prod):
  - `getChildren(owner)`, `getSignals(owner)`, `getParent(owner)`, `getSources(computed)`,
    `getObservers(node)`: walking the graph.
  - `setSignal(node, value)`: a devtools write. It runs as an unowned write
    (`runWithOwner(null, …)`), so `REACTIVE_WRITE_IN_OWNED_SCOPE` doesn't fire. A store property
    slot goes through the store's setter path.
  - `hooks.onOwner`, `hooks.onGraph(value, owner)` (every signal and store as it's registered,
    owned or not), `hooks.onUpdate`.
- **Owners are named.** `createComponent` sets `owner._name = "<TodoScreen>"` and `owner._loc`
  (its JSX site). `OBSERVE.ownerPath(subject)` gives `["<App>", "<TodoScreen>"]`.
- **Signals are listed on their owner.** `registerGraph` pushes each one onto `owner._signals` (in
  dev builds) and sets `signal._owner`.
- **We can get in.** Every host node keeps the owner it was created under (`HostNode.owner`,
  `packages/renderer/src/host.ts:411`), which the Elements tab already uses for component names
  (`devtools.ts`, `componentPath`). From a `testID`, the agent finds the view, then the component
  that rendered it, then that component's signals.

Two things it doesn't give:

- **Signals have no names by default.** `createSignal(x)` without `{ name }` leaves `_name` unset.
  See "Naming", below.
- **Values aren't public.** A node's value is `_value` and its name is `_name`. Wrap both in one
  function (`nodeValue`, `nodeName`) so a Solid upgrade has one place to fix. Our own tests would
  catch a break first.

## Naming

`@solidjs/compiler` (2.0.4, an Oxc binary with prebuilt platform packages) ships
`transformSourceNames(code, { filename, root })`. It names primitives after the identifier they're
assigned to, prefixed by the enclosing non-component function, and adds a `loc`:
`const [count, setCount] = createSignal(0)` becomes `createSignal(0, { name: "count", loc: … })`.
Only calls imported from `solid-js` / `@solidjs/signals` are touched, and an explicit `name` is
kept. `@solidjs/vite-plugin` runs it in dev. Our Babel and Metro pipeline doesn't.

**Checked:** on `apps/example/src/todo/todos.ts` it gives `createTodos.todos`,
`createTodos.filter`, `createTodos.visible`, `createTodos.activeCount`, `createTodos.doneCount`.

Two ways to wire it, for dev builds only (production output must not change):

1. **Solid's pass**, run on each module's source before Babel, in
   `@vipierozan99/solid-native-metro-config`'s transformer and in the testing package's Vitest
   plugin. Pros: Solid's naming exactly, maintained upstream. Cons: a native dependency, and a
   second source map to merge.
2. **Our own Babel visitor** in `@vipierozan99/solid-native-babel-preset`, doing the same
   rewrite: a `VariableDeclarator` whose init calls an imported `createSignal`, `createMemo`,
   `createStore`, `createProjection`, `createOptimistic`, `createOptimisticStore`. Pros: no new
   dependency, source maps for free, Metro and Vitest both get it through the preset. Cons: we
   keep its rules in step with Solid's.

Leaning toward 2, with Solid's output on `todos.ts` as its first test case. Either way, L1 tests
get the names too, so `diagnostics` and `ownerPath` read better there as well.

## The API

### In the app: the agent

New methods on `__SOLID_NATIVE_TEST__` (`packages/renderer/src/test-agent.ts`), all from `DEV`:

| Method | Does |
|---|---|
| `state(testID, index?)` | The component owner that rendered the view with that `testID`: its signals, memos and stores, by name, with kind, value (JSON) and `loc`. `index` picks one view when several match. |
| `get(testID, name)` | One node's value. `name` matches the full name (`createTodos.todos`) or a suffix after a `.` (`todos`). Several matches is an error that lists them. |
| `set(testID, name, value)` | `DEV.setSignal` on a signal, or on a store's property (`name` = `settings.theme`). Refuses a memo, naming what it derives from (`getSources`). |
| `globals()` / `get(null, name)` / `set(null, name, value)` | Signals created with no owner: see "Module-level state". |
| `dump(testID?)` | The owner tree below a view (or every root), names and values, for a terminal. |

"The component that rendered it" means: start from `HostNode.owner`, walk `getParent` up to the
first owner whose `_name` starts with `<` and isn't a built-in (`For`, `Show`, the providers; the
list `devtools.ts` already keeps), then take that owner's signals, plus those of the owners below
it that aren't components (a `createTodos` call made in the component body registers on the
component's owner; a memo's own signals register on the memo).

Values cross as JSON. Functions, UI values and cycles come back as `"[function]"`, `"[UIValue]"`
and `"[circular]"`, and can't be set.

A write is followed by the renderer's commit, one task later. The driver's `set` waits for idle,
as `tap` does.

### On the host: the driver

In `apps/example/e2e/driver/app.ts`:

```ts
const todos = app.state("todo-list");               // <TodoScreen>
await todos.set("todos", [todo("a", true), todo("b")]);   // waits for idle, like tap
expect(await todos.get("activeCount")).toBe(1);
await todos.dump();                                 // prints the tree

await app.until(() => todos.get("todos"), (list) => list.length === 2);
```

`app.until(read, predicate, { timeout })` polls any async read, not only a testID's node.
`app.keyboardShown()` moves out of `todo.e2e.ts`.

### At a terminal

`apps/example/scripts/state.mjs` and `eval.mjs`, as `pnpm e2e:state` and `pnpm e2e:eval`, on the
driver's CDP client (they take the device lock too):

```bash
pnpm e2e:state todo-list
```

```
<App> › <TodoScreen>   apps/example/src/todo/TodoApp.tsx:39
  createTodos.todos         signal  [4 items] [{"id":"a","title":"Buy milk","done":true}, …]
  createTodos.filter        signal  "all"
  createTodos.visible       memo    [4 items]
  createTodos.activeCount   memo    2
```

```bash
pnpm e2e:state todo-list set filter '"done"'
```

```bash
pnpm e2e:eval '__SOLID_NATIVE_TEST__.busy()'
```

`e2e:eval` is the raw `Runtime.evaluate`: for looking around, not for committed tests.

### In L1

`render()` in `@vipierozan99/solid-native-testing` returns the same `state(testID)` (synchronous
there), on the same agent code. That's where the graph walk is tested, in Node, before any
emulator run.

## The tests, after

`todo.e2e.ts` rewritten:

```ts
const todo = (id: string, done = false) => ({ id, title: id, done });

test("a row tapped right after a filter change re-binds the List takes the press", async () => {
  await app.open("todo");
  const todos = app.state("todo-list");
  await todos.set("todos", [todo("a", true), todo("b"), todo("c", true)]);

  for (let round = 0; round < 6; round++) {
    await app.tap("filter-done", { wait: false });
    await app.tap("filter-all", { wait: false });
    await app.tap("toggle-b");
    expect(await todos.get("activeCount")).toBe(round % 2 === 0 ? 1 : 2);
  }
});

test("Return adds the todo and the keyboard stays up for the next", async () => {
  await app.open("todo");
  const todos = app.state("todo-list");
  await todos.set("todos", []);
  await app.tap("new-todo", { ignore: ["animations"] });
  await app.ime([["commit", "Milk"], ["action"], ["commit", "Eggs"], ["action"]]);

  await app.until(() => todos.get("todos"), (list) => list.length === 2);
  expect((await todos.get("todos")).map((t) => t.title)).toEqual(["Milk", "Eggs"]);
  expect(await app.keyboardShown()).toBe(true);
});
```

And two that are impractical today:

```ts
test("each filter's empty state", async () => {
  await app.open("todo");
  await app.state("todo-list").set("todos", [todo("a")]);
  await app.tap("filter-done");
  expect((await app.query("empty")).text).toBe("No done todos.");
});

test("Clear done with a long list", async () => {
  await app.open("todo");
  const todos = app.state("todo-list");
  await todos.set("todos", Array.from({ length: 60 }, (_, i) => todo(`t${i}`, i % 3 === 0)));
  await app.reveal("clear-done");
  await app.tap("clear-done");
  expect(await todos.get("todos")).toHaveLength(40);
  expect((await app.query("active-count")).text).toBe("40 left");
});
```

### Arrange, act, assert

docs/testing.md, "Input", leaves out JS shortcuts for actions: "it would skip what we most need to
test". That stays. State access is for **arrange** (seeding) and **assert** (reading back). The
**act** stays real input over adb, so the gesture handler, the List's recycling and the IME run as
on device. Write that rule into testing.md with the feature.

## Limits and open questions

1. **Module-level state.** The Metro polyfill runs each module's factory with no owner
   (docs/dx.md, "Owners"), so a store at a module's top level has `_owner = null` and is on no
   owner's list. The agent installs `DEV.hooks.onGraph` and keeps unowned nodes in a map by name,
   as weak refs. It must be installed before app modules load: the renderer's setup loads first,
   but check that order. `onGraph` is a single slot: check nothing else (RN DevTools) sets it, or
   chain to the previous one.
2. **Stores.** A property write goes through `DEV.setSignal` on the property's slot node. Replacing
   a whole store (`set("settings", {...})`) has no devtools path: find one (the store's own setter
   through `reconcile`, if it can be reached from the proxy) or refuse it with a clear error. Not
   tried.
3. **Repeated components.** List rows are many `<TodoRow>`s. Addressing by `testID` picks one
   (`app.state("row-b")`), which fits the tests. Recycled List rows are rebound, so a row's owner is
   the slot's, not the item's: check what `state()` shows for one.
4. **Names are variable names.** Renaming `todos` breaks a test that uses it, which a probe would
   have avoided. Suffix matching softens it. Probes stay, for packages that want a stable name.
5. **Memos.** Check whether `getSignals` lists memos, or only signals and stores (memos are owners,
   so `getChildren` finds them). `dump` should show both.
6. **Async signals.** A signal whose value is pending throws `NotReadyError` on a tracked read.
   Reading `_value` doesn't track, but check what a pending async memo holds and show it as
   `"[pending]"`.
7. **Persistent storage.** None of this reaches MMKV or a file. A real app's storage still needs
   `adb shell pm clear` to reset, or seeding through the app's signals so its `save` runs.

## iOS

Nothing here is platform-specific: the agent is JS in Hermes, the channel is the same CDP through
the inspector proxy, and the naming is a build step. The CLIs use the driver's CDP client, not
adb, apart from the device lock and finding the app.

## Order

1. **Naming.** The Babel visitor (or Solid's pass) in the preset, dev builds only. A test: the
   names for `todos.ts` match Solid's pass; production output unchanged. `pnpm check:bundle` still
   passes.
2. **The agent's `state`, `get`, `set`, `dump`**, with the graph walk tested in L1 through
   `render()`'s `state(testID)`. Unowned signals through `onGraph`.
3. **The driver**: `app.state`, `app.until`, `app.keyboardShown`.
4. **The CLIs**: `pnpm e2e:state`, `pnpm e2e:eval`.
5. **The tests**: `todo.e2e.ts` rewritten, the two new tests, run on the emulator.
6. **Docs**: testing.md (the API, the arrange/act/assert rule), devtools.md (`e2e:state`), and this
   plan's status.
