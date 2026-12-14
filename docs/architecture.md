# Architecture

Solid Native is a native layer for Solid 2.0 (2.0.4) on React Native's bridgeless architecture
(Fabric, JSI, TurboModules), RN 0.89 (0.88 in Expo apps, which Expo SDK 58 pins). This page is
the mental model: how the layers fit, why they're built this way, and the gotchas that follow.
docs/parity.md has where each feature stands against React Native and Expo.

Everything below runs on Android (checked on the emulator) unless it says otherwise. iOS has
never been built.

---

## 1. Goals

- Solid 2.0's fine-grained reactivity and async graph (pending states, no tearing) on native UIs.
- Reuse React Native's new architecture below React: Hermes, JSI, TurboModules, the C++ Fabric
  core, platform mounting.
- Animations, gestures and input handling on the UI thread.
- RN + Expo's developer experience: project generation, native modules, fast refresh, routing.

---

## 2. The React Native stack, from platform up

```
┌───────────────────────────────────────────────────────────────┐
│ JS: React + ReactFabric, Libraries/ (View, Animated, ...)      │  ← replaced by Solid Native
├───────────────────────────────────────────────────────────────┤
│ JSI: nativeFabricUIManager, TurboModules                       │  ← used as is
├───────────────────────────────────────────────────────────────┤
│ C++ Fabric core: ShadowNodes, Yoga, commit, diff, mounting,    │
│   events, RuntimeScheduler (the JS event loop)                 │
├───────────────────────────────────────────────────────────────┤
│ Bridgeless host (ReactHost / RCTHost), Hermes                  │
├───────────────────────────────────────────────────────────────┤
│ Platform mounting: Android / UIKit views, main thread          │
└───────────────────────────────────────────────────────────────┘
```

What matters below:

- **Fabric's tree is immutable.** Host elements are `ShadowNode`s; `ShadowNodeFamily` is the
  stable identity across clones. An update clones the node and its ancestors and commits a new
  root; the commit runs Yoga, diffs against the mounted tree, and the platform applies the
  mutations on the main thread.
- **`nativeFabricUIManager`** is the JS surface: `createNode`, `cloneNodeWithNewProps`,
  `cloneNodeWithNewChildren`, `completeRoot`, `registerEventHandler`, `measure*`,
  `dispatchCommand`. Nothing in it is React-specific.

---

## 3. The core tension

Fabric is a persistent tree built for React: build the next tree while the current one stays
mounted, then swap. Solid has no reconciler; it mutates: "set prop X on node N", "insert A
before B". A Fabric commit per Solid write would clone O(depth) nodes and run a full commit each
time. So the renderer collects Solid's writes and turns each task's dirty set into one commit.

---

## 4. Integration strategy

### A JS mirror over the stock binding

```
Solid writes ──> HostNode mirror (JS) ──dirty paths──> one completeRoot per task ──> Fabric
```

- One JS `HostNode` per host element (`packages/renderer/src/host.ts`): children, current props,
  the pending prop diff, and the last ShadowNode built for it.
- Solid's universal renderer (`@solidjs/universal`, vendored) mutates mirrors and marks the node
  and its ancestors dirty.
- The commit rebuilds only dirty paths (`createNode`, `cloneNodeWith…`), then one `completeRoot`.
  Clean subtrees keep their ShadowNode pointer, so Fabric's differ skips them.
- The binding's methods are read once (`getFabric()` in `binding.ts`): reading a method off
  `nativeFabricUIManager` costs about 16 times a call (docs/benchmark.md, "JSI call costs").

A small C++ TurboModule, `SolidNative` (`packages/renderer/cpp`, autolinked), does what JS can't:

- `scheduleRenderingUpdate`: commits in RN's "update the rendering" step (§9.2).
- `ConstraintsHook`: re-lays out a surface on the first JS commit after its size changed (§14).
- `MountPipeline`: keeps native views across parent moves, runs the transition animator, and flies
  views in a per-surface overlay (docs/transitions.md).

### Why not a mutable-handle C++ binding

Handles as `ShadowNodeFamily`s with C++-side queues (as Reanimated does) save little, measured
(docs/benchmark.md, "JSI call costs" and "Props from C++"): a JSI call costs about 14 ns, most of
`createNode`'s cost is Fabric parsing props (which every renderer pays), and no JS wrapper per
node saves about 0.7 µs per View. The mirror costs about 5 ms per 1,000 created rows.

---

## 5. Why fine-grained reactivity stops at the commit

- **Fabric's diff is already cheap:** unchanged subtrees are shared by pointer, so diff cost
  scales with changed paths × depth, not tree size.
- **The real costs are props parsing, cloning, Yoga and text measurement** (docs/benchmark.md).
- **Layout limits granularity:** a text change can resize its parent and move siblings.

Emitting mutations directly, a mutable native tree, or driving platform views directly would each
give up parts of RN's shared C++ core for little. So mounting keeps Fabric's immutable tree with
one commit per task, and only animation, gesture and text input values get a UI-thread graph (§6).

---

## 6. UI-thread layer and reactive graph

Two graphs: the JS one (Solid, app state) and a small one on the UI thread for per-frame values.
The UI side runs on `react-native-worklets`' UI runtime (split out of Reanimated 4; React-free
with one Metro redirect):

```
renderer      pure JS; a seam (setUIPropsHandler) for UI values and on<Event>UI props
   ▲
core ──requires──> react-native-worklets
   │   the UI-thread layer: runtime, native module, ops queue, on<Event>UI props, Babel plugin
   ▲
animated      UI values, memos, bindings, animations, colors, transitions, refs, the keyboard
   ▲
svg, skia, navigation, bottom-sheet, testing
```

**Core's UI-thread layer** (`@vipierozan99/solid-native-core`, `src/ui/`, `cpp/`), in every app:

- `__solidUI` on the UI runtime (`src/ui/host.ts`): each node's `on<Event>UI` handlers and native
  target, event dispatch, text inputs' edits (docs/textinput.md), measure, view commands. Other
  packages extend it.
- The JS side (`src/ui/layer.ts`): `runSync`/`runAsync`, and one ops queue that delivers JS's
  changes right after the commit of the task that made them. An op for a node waits for the
  node's first commit; other packages queue on it, so order holds. `@vipierozan99/solid-native-core/ui`
  exports it to our packages; it isn't app API.
- The C++ TurboModule `SolidCore` (`cpp/SolidCoreModule.*`, spec `specs/NativeSolidCore.ts`):
  commits through RN's AnimationBackend, delivers `on<Event>UI` events, measures, runs view
  commands, and calls core's Android text input through JNI. It has a codegen spec because
  autolinking registers a C++ module only for a package with a codegen library
  (`react-native.config.js`).
- The Babel plugin that makes `on<Event>UI` props worklets: `@vipierozan99/solid-native-core/babel`.
- A fake for unit tests that runs the host in the JS runtime (`src/ui/testing.ts`).

**The value graph** (`@vipierozan99/solid-native-animated`, docs/animated.md) sits on core's
queue and host. Its C++ module, `SolidUI`, holds layout transitions and `progress`.

The model:

- **JS owns app state.** `toUI` (JS → UI, delivered with its commit) and `toJS` (UI → JS, at most
  once per flush) are the only doors between the graphs.
- **UI memos track dynamically,** like Solid: a memo depends on what it read last time
  (Reanimated's mappers capture dependencies statically).
- **Every UI update is a commit to the shadow tree,** layout or not, one per flush, through RN's
  C++ `AnimationBackend`; its registry re-applies UI values over later JS commits. Writing
  non-layout props straight to views costs 15% of Android's main thread at 800 animated views
  (docs/animated.md, "Two React Native behaviors this depends on").

**iOS.** Core has no podspec yet: it needs one that builds `cpp/`, and codegen's
`modulesProvider` for `SolidCore`. Owning a text input's edit is possible: UIKit asks a text
field's delegate before each edit (`textField:shouldChangeCharactersInRange:replacementString:`),
which RN's iOS input forwards.

---

## 7. Text input: UI-thread transforms

In RN, native applies a keystroke before JS sees it, so a controlled `TextInput` that rewrites
its value shows the raw character for a frame and the cursor can jump. Here the text is
native-owned, and a controller worklet (`onChangeUI`) accepts, rewrites or refuses each change on
the UI thread before it's drawn. JS reads the result and writes with commands (`setText`), not a
controlled `value`. Details: docs/textinput.md.

---

## 8. Solid 2.0's async model and Fabric

A tap, start to screen:

```
native event ─> handler runs; Solid flushes its writes synchronously
            ─> microtasks (more Solid flushes, no commit)
            ─> "update the rendering": one completeRoot, then UI ops for that commit ─> mount
```

- Solid 2.0 holds effects until async work settles; a settled batch goes out as one
  `completeRoot`, so the screen never shows a half-applied update.
- **Discrete events** (taps, key presses) flush synchronously (`events.ts`), so the next event in
  a batch sees the previous one's writes. The commit still waits for the end of the task (§9.2).
- **Layout reads** (`measure`, `measureInWindow`, `measureLayout` on a `ref`) commit pending
  changes first, like forced layout in a browser. `flushSync()` commits at once, for code that
  must hand native a committed tree.

---

## 9. Known holes and risks

### 9.1 JS/UI boundary timing

A value JS hands to the UI graph must mount in the same frame as its commit. It goes through the
AnimationBackend right after the renderer's commit, in the same rendering update
(docs/animated.md, "Same frame"); pushed during the task, it would race the commit. Android only.

### 9.2 Event loop alignment

Bridgeless RN runs task → microtasks → "update the rendering". Solid flushes on microtasks, so
committing in a microtask would commit two or three times per tap. The renderer queues its commit
with `RuntimeScheduler::scheduleRenderingUpdate`, so a task commits once. Without the native
module (unit tests) it commits in a microtask. The `mounts` screen checks it (docs/running.md,
"One commit per task"). `measure` on a node that has left the tree never calls back, as in React.

### 9.3 Worklet closures

A JS signal read inside a worklet doesn't exist on the UI runtime. The Babel plugin fails the
build when a worklet reads one (docs/animated.md, "API"), but it works on bindings: a signal
passed in through props isn't caught.

### 9.4 Ownership across runtimes

UI values, gestures and running animations are disposed with their Solid owner. Created with no
owner, a UI value lives until the app exits (docs/dx.md, "Owners").

### 9.5 Pending trees and node identity

Nodes of a pending branch exist in JS but not in a committed tree. UI bindings wait for the
node's first commit; the backend keys on `ShadowNodeFamily`, which survives clones.

### 9.6 Lists

`<For>` keeps identity per item and mounts every row. Long lists use core's recycling `List`
(docs/list.md).

### 9.7 Private C++ API churn

The `SolidNative` module, the mount pipeline and the AnimationBackend use Fabric internals, so the
supported RN minors are pinned (0.88, 0.89). No CI against RN nightlies.

### 9.8 Ecosystem

Native modules and libraries' native sides work unchanged; anything shipped as React components
doesn't (docs/dx.md, "Libraries"). React and Solid surfaces in one app are a non-goal (§14).

---

## 10. User code sketch

The API in one screen and one row.

```tsx
import { createSignal, createMemo, createEffect, action, isPending, Loading, For, Show } from "solid-js";
import { View, Text, TextInput, ScrollView, chain, filter, upperCase } from "@vipierozan99/solid-native-core";
import { createUIValue, createUIMemo, toUI, toJS, withSpring } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";

export function ContactSearch() {
  const [query, setQuery] = createSignal("");
  // An async memo: while a new query is in flight, the previous results stay on screen.
  const results = createMemo(() => api.searchContacts(query()));
  const count = createMemo(() => results().length);
  // Split effect: the first function tracks, the second applies the side effect.
  createEffect(() => count(), (n, prev) => { if (prev !== undefined && n === 0) console.log("no results"); });

  const scrollY = createUIValue(0);
  const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
  const headerHeight = createUIMemo(() => {
    "worklet";
    return compact() ? 56 : Math.max(56, 140 - scrollY()); // scrollY is a dependency only while not compact
  });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: headerHeight }}>
        <Text style={{ fontSize: 22 }}>Contacts</Text>
        <TextInput
          placeholder="Search by code"
          onChangeUI={chain(filter(/[A-Za-z0-9 ]/), upperCase)} // on the UI thread, before the text is drawn
          onChangeText={setQuery}
        />
        <Show when={isPending(() => results())}><Text>Updating…</Text></Show>
      </View>
      <Loading fallback={<Text>Loading contacts…</Text>}>
        <ScrollView onScrollUI={(e) => { "worklet"; scrollY.set(e.contentOffset.y); }}>
          <Text>{count()} results</Text>
          <For each={results()}>{(contact) => <SwipeRow contact={contact} />}</For>
        </ScrollView>
      </Loading>
    </View>
  );
}

const archive = action(function* (id: string) { yield api.archiveContact(id); });

function SwipeRow(props: { contact: Contact }) {
  const x = createUIValue(0);
  const archived = toJS(createUIMemo(() => x() < -300), false); // UI → JS, at most once per flush
  const pan = createPanGesture({
    activeOffsetX: [-10, 10],
    onUpdate: (e) => { "worklet"; x.set(e.translationX); },
    onDeactivate: (e) => {
      "worklet";
      x.set(withSpring(e.translationX < -120 ? -400 : 0, { velocity: e.velocityX }));
    },
  });
  createEffect(archived, (gone) => { if (gone) archive(props.contact.id); });
  const opacity = createUIMemo(() => { "worklet"; return 1 - Math.min(1, Math.abs(x()) / 300); });

  return (
    <GestureDetector gesture={pan}>
      <View style={{ transform: [{ translateX: x }], opacity }}>
        <Text>{props.contact.name}</Text>
      </View>
    </GestureDetector>
  );
}
```

- **One mental model, two threads.** UI values are read by calling them, like signals, but only
  inside worklets. JS can't read them synchronously; `toUI` and `toJS` cross over.
- **Style props take UI values directly.** The UI thread commits them; JS commits leave those
  keys alone.
- **Async stays in the JS graph.** The UI graph only holds synchronous per-frame values.
- **`<For>` is fine for short lists;** long ones use `List` (docs/list.md).

---

## 11. Layer by layer

| Layer | Reused from RN | Ours | Status |
|---|---|---|---|
| Platform mounting | Fully | Nothing | |
| Bridgeless host, Hermes, JSI | Fully | Surface start and stop (`registerApp`) | Done |
| C++ Fabric core | Fully | `SolidNative` module: commit scheduling, constraints hook, mount pipeline (§4) | Done, Android |
| TurboModules, native modules | Fully | Nothing | Works |
| JS renderer | Nothing | Solid universal renderer, JS mirror, commit scheduler, events | Done |
| Core components | Native views and view configs | All JS components (docs/components.md) | Common ones done |
| UI-thread layer | Worklets runtime, AnimationBackend | Core's host: `on<Event>UI`, text inputs, the op queue (§6) | Done, Android |
| Animation | Worklets runtime, AnimationBackend | UI graph, transitions (docs/animated.md, docs/transitions.md) | Done, Android |
| Gestures | RNGH's native recognizers | Solid API over its protocol (docs/gestures.md) | Done, Android |
| Expo modules | Function-based modules, native views | Runtime without React, config plugin, `requireNativeView` (docs/dx.md, "Expo") | Done, Android |
| Tooling | Metro, Hermes debugger, Babel, RN DevTools | Metro config, Babel preset, fast refresh, error overlay, Elements tab (docs/dx.md, docs/devtools.md) | Done |
| Project tooling | Expo prebuild and config plugins | `create-solid-native`, template, packages on npm (0.0.1) | Done, Android |
| Routing | react-native-screens' native side | Native stack, tabs, a drawer, deep links (docs/navigation.md) | Partial: no file-based routing |

- **Surfaces.** `registerApp(appKey, App)` installs `RN$AppRegistry` and `RN$stopSurface`
  (`packages/renderer/src/surface.ts`), the globals native calls to start and stop a surface, in
  place of React's `AppRegistry`.
- **Events.** The renderer registers Fabric's event handler with its `HostNode` as the instance
  handle, so events go straight to Solid handlers. Bubbling events run `on<Name>Capture` from the
  root down, then `on<Name>` back up; others are direct. Native components with their own events
  call `registerEventTypes` (`events.ts`). There's no JS responder: presses, scroll views and
  switches are gestures (docs/gestures.md).
- **Expo modules.** Function-based modules work unchanged; view-based ones reuse the native view
  behind a Solid component. A module's React wrapper or hooks can't be used.
- **Routing.** No file-based routing, and navigation isn't a Solid transition (keeping the old
  screen until the new one's data settles).

---

## 12. Prior art

- **NativeScript + Solid:** a mutable DOM-like model with no shadow tree.
- **Rehax:** a thin C++ layer over native UI with a SolidJS renderer; a reference for a
  mutable-handle binding.
- **Lynx (ByteDance):** a framework-agnostic engine with main/background threads; no mature Solid
  port.
- **Reanimated's C++:** a non-React writer committing to Fabric's tree, and layout animations at
  the mount layer.
- **Jetpack Compose:** its `Applier` is the reference design for renderer ops one layer down.
- **SwiftUI's attribute graph:** a native fine-grained dependency graph.

---

## 13. Milestones

Done on Android: the pipeline (M1), commit scheduling (M2), the UI graph and gestures (M3,
docs/animated.md, docs/gestures.md), TextInput (M4, docs/textinput.md), `List` (M5,
docs/list.md), DX (M6, docs/dx.md, docs/devtools.md).

In progress, M7, ecosystem. Done so far: navigation (docs/navigation.md), libraries' and Expo
modules' native views (docs/dx.md), transitions (docs/transitions.md), the component kit
(docs/components.md), SVG (docs/svg.md), Skia (docs/skia.md), a bottom sheet
(docs/bottom-sheet.md), unit tests for apps (docs/testing.md). What's next is the list at the end
of docs/parity.md.

---

## 14. Renderer notes

Constraints to know before changing the renderer.

- **React must never load.** `registerEventHandler` keeps a single callback, and `ReactFabric`
  registers its own as soon as it loads; RN's default setup also installs React's `AppRegistry`
  and LogBox. So the renderer has its own environment setup (`packages/renderer/src/setup.ts`):
  RN's polyfills without `AppRegistry`, LogBox or React DevTools. `pnpm check:bundle` fails if
  React's renderer gets into the example's bundle.
- **Clone calls take children as a plain array** (`passChildrenWhenCloningPersistedNodes`):
  a rebuilt parent is one JSI call, not 1 + N.
- **Colors** are converted in JS (`@react-native/normalize-colors`): Fabric parses color strings
  only behind `enableNativeCSSParsing`. The renderer sends signed ARGB ints.
- **Text nodes.** `@solidjs/universal` recreates every string's text node in a mixed children
  array on each update, so the renderer vendors it (`packages/renderer/src/vendor`) with text
  reuse, as `@solidjs/web` does.
- **Dev JSX props.** `@react-native/babel-preset` adds `__self` (the global object) and `__source`
  to every JSX element in dev. As native props, `__self` makes `RawProps` allocate until the app
  is OOM-killed, so `setProperty` drops both.
- **A surface's new size.** RN commits the new layout constraints from Android's main thread, and
  Fabric doesn't update the ShadowNodes JS holds for that commit. A later JS commit with no layout
  change would hand back the old layout (a screen stuck shrink-wrapped). `ConstraintsHook`
  (`SolidNativeModule.cpp`) dirties the root of the first JS commit after the change.
- **Moves across parents.** Fabric's diff matches children only within one parent, so a move is
  `Remove` + `Delete` + `Create` + `Insert` of one tag, and Android runs every `Delete` last,
  deleting the view it just created. The mount pipeline's `keepMovedViews` (`MountRewrites.h`)
  rewrites it into a move (docs/transitions.md, decision 24). Moving a node to another surface
  throws.
- **Reordered children** are appended one by one: Yoga takes a same-length child list as clean
  when each child's style matches the old one at its index (docs/transitions.md, decision 16).
