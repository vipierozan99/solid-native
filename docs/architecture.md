# Architecture

Solid Native is a native layer for Solid 2.0 (2.0.4) on React Native's bridgeless architecture
(Fabric, JSI, TurboModules), RN 0.88.1. This page covers how it's built, why, the known risks,
and what's done. docs/parity.md has where each feature stands against React Native and Expo.

Everything below runs on Android (checked on the emulator) unless it says otherwise. iOS has
never been built.

---

## 1. Goals

- Bring Solid 2.0's fine-grained reactivity and async graph (pending states, transitions, no
  tearing) to native UIs.
- Reuse as much of React Native's new architecture as possible: Hermes, JSI, TurboModules, the
  C++ Fabric core, and platform mounting.
- Animations, gestures and input handling run on the UI thread.
- Match the RN + Expo developer experience over time: project generation, native modules, fast
  refresh, routing, builds.

---

## 2. The React Native stack, from platform up

```
┌───────────────────────────────────────────────────────────────┐
│ JS: React + ReactFabric host config (react-native-renderer)    │  React-specific
│     Libraries/: View, Text, ScrollView, Animated, Pressability │  mostly React-specific
├───────────────────────────────────────────────────────────────┤
│ JSI host objects: nativeFabricUIManager, TurboModules          │  framework-agnostic API
├───────────────────────────────────────────────────────────────┤
│ C++ Fabric core (ReactCommon/react/renderer):                  │
│   ShadowNode / ShadowNodeFamily, ComponentDescriptors, Props,  │
│   Yoga layout, ShadowTree commit, Differentiator,              │
│   MountingCoordinator, EventEmitter / EventDispatcher,         │
│   RuntimeScheduler (JS event loop, priorities, microtasks)     │  agnostic in code, React-shaped in design
├───────────────────────────────────────────────────────────────┤
│ Bridgeless host: ReactHost (Android) / RCTHost (iOS),          │
│   ReactInstance, Hermes runtime, RuntimeExecutor               │
├───────────────────────────────────────────────────────────────┤
│ Platform glue: iOS RCTMountingManager + ComponentViews         │
│   Android FabricUIManager + MountingManager (via fbjni)        │
├───────────────────────────────────────────────────────────────┤
│ UIKit / Android Views, main thread, CADisplayLink/Choreographer│
└───────────────────────────────────────────────────────────────┘
```

- **Platform glue** applies `ShadowViewMutation`s (create, insert, remove, update props,
  update layout) to native views on the main thread. No React knowledge here.
- **Bridgeless host** owns the Hermes runtime, the JS thread and a `RuntimeExecutor`, installs
  the JSI bindings, loads the bundle and starts surfaces.
- **C++ Fabric core.** Host elements are immutable `ShadowNode`s; `ShadowNodeFamily` is the
  stable identity across clones. An update clones the node and its ancestors and commits a new
  root. A commit runs Yoga and diffs the old tree against the new one. `MountingCoordinator`
  hands the mutations to the platform. Native events go to a JS handler the renderer registers,
  with the "instance handle" the renderer gave at node creation.
- **`nativeFabricUIManager`** is React's contact surface, persistent-tree shaped: `createNode`,
  `cloneNodeWithNewProps`, `cloneNodeWithNewChildren`, `completeRoot`, `registerEventHandler`,
  `measure`, `measureInWindow`, `measureLayout`, `dispatchCommand`.
- **JS.** `ReactFabric` is a React reconciler host config in persistent mode. Everything in
  `Libraries/` sits on top. Solid Native replaces this layer and keeps everything below it.

---

## 3. The core tension

Fabric is a persistent, immutable tree built for React's concurrent model: build the next tree
while the current one stays mounted, then swap. Solid is a fine-grained mutator with no
reconciler: "set prop X on node N", "insert A before B".

One Fabric commit per Solid mutation would cost O(depth) cloning plus a full commit per write.
So the renderer collects Solid's writes and turns each flush's dirty set into one commit.

---

## 4. Integration strategy

### A JS mirror over the stock binding

- One JS `HostNode` per host element (`packages/renderer/src/host.ts`): children, current
  native props, pending prop diff, and the last ShadowNode built for it.
- Solid's universal renderer (`@solidjs/universal`, vendored) mutates mirrors and marks the
  node and its ancestors dirty.
- The commit rebuilds only dirty paths: `createNode` for new nodes,
  `cloneNodeWithNewProps` / `cloneNodeWithNewChildren(AndProps)` for changed ones, then one
  `completeRoot`. Clean subtrees keep their ShadowNode pointer, so Fabric's differ skips them.
- The binding's methods are read once (`getFabric()` in `binding.ts`): reading a method off
  `nativeFabricUIManager` costs about 16 times a call (docs/benchmark.md, "JSI call costs").

A small C++ TurboModule, `SolidNative` (`packages/renderer/cpp`), adds what JS can't do:

- `scheduleRenderingUpdate`: runs the commit in RN's "update the rendering" step (§9.2).
- `ConstraintsHook`: a commit hook that re-lays out a surface on the first JS commit after its
  size changed (§14).
- `MountPipeline`: the only `MountingOverrideDelegate` on the renderer's surfaces. It keeps
  native views when a node moves to another parent, runs the transition animator, and flies
  views in a per-surface overlay (docs/transitions.md).

Apps get the module through autolinking, with no native setup. Its iOS podspec is written but
has never compiled.

### Why not a mutable-handle C++ binding

The alternative is a host object whose handles are `ShadowNodeFamily`s: `setProps`,
`insertBefore` and `remove` enqueue in C++, and `flush()` does one `ShadowTree::commit` for all
affected paths, as Reanimated does. Measured on the emulator (docs/benchmark.md, "JSI call
costs" and "Props from C++"), it saves little:

- A JSI call costs about 14 ns: the 10,000 calls that build 1,000 rows cost about 0.14 ms.
- Most of `createNode`'s cost is Fabric parsing props (`RawPropsParser`), which every renderer
  pays. Building props as `folly::dynamic` in C++ moves that work; it doesn't shrink it.
- Keeping nodes in C++ (no JS wrapper per ShadowNode) saves about 0.7 µs per View.
- Batching ops into one call per 200 rows saves at most about 2 ms per 1,000 rows, for an op
  encoding, a string table and handle arrays.
- One commit per task and sync flushes for discrete events and layout reads work on the JS
  mirror, through the `SolidNative` module (§8, §9.2).

The mirror costs about 5 ms per 1,000 created rows, and a JS wrapper per ShadowNode.

---

## 5. Why fine-grained reactivity stops at the commit


- **Fabric's diff is already cheap.** Unchanged subtrees are shared by pointer, and the
  Differentiator short-circuits on pointer equality. Diff cost scales with changed paths ×
  depth, not tree size.
- **The real costs are props parsing, cloning, Yoga and text measurement**
  (docs/benchmark.md). Removing the diff alone buys little.
- **Layout limits granularity.** A text change can resize its parent and shift siblings, so a
  fine-grained pipeline still needs Yoga's changed frames.

The alternatives, least to most radical:

1. Emit mutations directly and keep the immutable tree. Skips the diff but needs a fork of
   `MountingCoordinator` (private C++). Modest payoff.
2. A mutable native tree with a Compose-style `Applier`. Loses safe concurrent reads, off-thread
   layout and multi-version trees.
3. Native signals: a reactive graph on the UI thread bound to view props. Big payoff for
   animation and gestures, costly as a general model (two graphs to keep consistent, async needs
   a native counterpart).
4. Skip the shadow tree and drive platform views directly (NativeScript-style). Loses RN's shared
   C++ core.

So Solid Native keeps Fabric's immutable tree for mounting, with one commit per task (§4), and
has a UI-thread graph only for animation, gesture and text input values (option 3, narrowly:
§6).

---

## 6. UI-thread layer and reactive graph

Two layers on the `react-native-worklets` UI runtime (split out of Reanimated 4; it runs
React-free with one Metro redirect), not a runtime of our own:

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

**Core's UI-thread layer** (`@vipierozan99/solid-native-core`, `src/ui/`, `cpp/`). Every app has
it, since core requires `react-native-worklets`.

- The host on the UI runtime, `__solidUI` (`src/ui/host.ts`): each node's `on<Event>UI`
  handlers and native handle (its target), event dispatch, text inputs' edits decided before they
  apply (docs/textinput.md), measure, view commands, text writes. Other packages extend it: ops it
  doesn't know go to them, and so do nodes that leave.
- The JS side (`src/ui/layer.ts`): `runSync`/`runAsync`, one ops queue that delivers JS's changes
  right after the commit of the task that made them (an op for a node waits for its first
  commit; other packages queue theirs on it, so order holds), `on<Event>UI` props through the
  renderer's seam, and owner cleanup for a node's UI-thread state. `@vipierozan99/solid-native-core/ui`
  exports it to our packages; it isn't app API.
- The C++ TurboModule `SolidCore` (`cpp/SolidCoreModule.*`, spec `specs/NativeSolidCore.ts`):
  `createTarget` and `createApplier`, which commits through RN's AnimationBackend, delivers
  `on<Event>UI` events, measures, runs view commands and calls core's Android text input
  (`SolidTextInputs`, `SolidEditText`) through JNI. Core's Android library declares it to
  autolinking (`react-native.config.js`: `cxxModuleCMakeListsPath`, `cxxModuleHeaderName`); its
  codegen runs in core's own Gradle build. Autolinking registers a C++ module only for a package
  with a codegen library, so the module has a spec.
- The Babel plugin that makes `on<Event>UI` props worklets: `@vipierozan99/solid-native-core/babel`
  (it also recognizes animated's names, `createUIMemo` and the rest).
- The fake for unit tests, which runs the host in the JS runtime (`src/ui/testing.ts`).

**The value graph** (`@vipierozan99/solid-native-animated`, docs/animated.md): UI values, memos,
bindings, animations, colors, refs and scroll offsets, the keyboard, on core's queue and host.
Its own C++ module, `SolidUI`, holds layout transitions (LayoutAnimator, docs/transitions.md)
and `progress`.

- Values and memos have Solid-style dynamic tracking: a memo depends on what it read last time.
  Reanimated's mappers capture dependencies statically and recompute whole style objects.
- RN 0.88's C++ `AnimationBackend` does the native work: frame callbacks, commits from the UI
  thread, and a registry plus commit hook that keep UI values over later JS commits. There's no
  commit hook of our own for this.
- Every UI update, layout or not, is committed to the shadow tree, one commit per flush, as
  Reanimated does by default. Writing non-layout props straight to views costs 15% of Android's
  main thread at 800 animated views (docs/animated.md, "Two React Native behaviors this depends
  on").
- The JS graph is the source of app state. `toUI` and `toJS` are the only doors between the
  graphs.

Reanimated proves the model: layout props animate from the UI thread through a commit and Yoga
per frame; a registry re-applies the latest animated props to every JS commit; shared values and
mappers are already a reactive graph.

**iOS.** Core has no podspec yet: it needs one that builds `cpp/`, and codegen's
`modulesProvider` for `SolidCore`, as the renderer and animated have. Owning a text input's edit
is possible there: UIKit asks a text field's delegate before each edit
(`textField:shouldChangeCharactersInRange:replacementString:`, `textView:shouldChangeTextInRange:`),
which RN's iOS input forwards.

---

## 7. Text input: UI-thread transforms

In RN, native applies a keystroke before JS sees it. A controlled `TextInput` that
transforms its value (uppercase, masks, length limits) shows the raw character for a frame, and
the cursor can jump.

So here:

- A controller (`onChangeUI`) runs on the UI thread, synchronously in the native text-change
  callback, before the text is drawn. It's a worklet that accepts, rewrites or refuses each
  change; the raw keystroke is never shown.
- The text is native-owned: native writes, Solid reads. JS writes are commands (`setText`,
  `setSelection`), not a controlled-value loop.

Details: docs/textinput.md.

---

## 8. Solid 2.0's async model and Fabric

- Solid 2.0 holds effects until async derivations settle: natural commit boundaries, no tearing.
- Fabric's persistent tree fits "show the old UI, prepare the new one, swap". A settled batch
  goes out as one `completeRoot`.
- **Discrete events** (taps, key presses) run Solid's pending work synchronously
  (`events.ts`), so the next event in a batch sees the previous one's writes. The commit still
  waits for the end of the task (§9.2).
- **Layout reads** (`measure`, `measureInWindow`, `measureLayout`, on a view's `ref`, as RN's)
  commit pending changes first, like forcing layout in a browser. `flushSync()` commits at once,
  for code that must hand native a committed tree.

---

## 9. Known holes and risks

### 9.1 JS/UI boundary timing

A value JS hands to the UI graph must mount in the same frame as the commit it goes with. The
values go through the AnimationBackend's commit path right after the renderer's commit, in the
same rendering update (docs/animated.md, "Same frame"); pushing them during the task would race
the commit. Android only.

### 9.2 Event loop alignment

Bridgeless RN runs task → microtasks → "update the rendering" (mount). Solid flushes on
microtasks, so committing in a microtask would commit two or three times per tap. The renderer
queues its commit with `RuntimeScheduler::scheduleRenderingUpdate`
(`SolidNative.scheduleRenderingUpdate`), so a task commits once, after its microtasks. Without
the module (tests), it commits in a microtask. The `mounts` screen checks it (docs/running.md,
"One commit per task"). `measure` on a node that has left the tree doesn't call back, as with
React's host instances.

### 9.3 Worklet closures

A JS signal read inside a worklet doesn't exist on the UI runtime.
`@vipierozan99/solid-native-core/babel` fails the build when a worklet reads a JS signal
(docs/animated.md, "API"). It works on bindings, so a signal passed through props isn't caught.

### 9.4 Ownership across runtimes

UI-thread values, gestures and running animations are disposed with their Solid owner. Created
with no owner, a UI value lives until the app exits (docs/dx.md, "Owners").

### 9.5 Pending trees and node identity

Nodes of a pending branch exist in JS but not in a committed tree. UI bindings wait for the
node's first commit; the backend works on `ShadowNodeFamily`, which survives clones.

### 9.6 Lists

`<For>` keeps identity per item; native virtualization recycles cells. Core has a recycling
`List` (docs/list.md).

### 9.7 Private C++ API churn

The `SolidNative` module, the mount pipeline and the AnimationBackend use Fabric internals and
two "unstable" feature flags, so RN versions are pinned. Open: no CI against nightlies.

### 9.8 Ecosystem

Native modules and libraries' native sides work unchanged; anything shipped as React components
doesn't (docs/dx.md, "Libraries"). React and Solid surfaces in one app are a non-goal (§14).

---

## 10. User code sketch

The API in one screen and one row.

```tsx
import {
  createSignal, createMemo, createEffect, action,
  isPending, Loading, For, Show,
} from "solid-js";
import { View, Text, TextInput, ScrollView, chain, filter, upperCase } from "@vipierozan99/solid-native-core";
import { createUIValue, createUIMemo, toUI, toJS, withSpring } from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";

export function ContactSearch() {
  const [query, setQuery] = createSignal("");

  // An async memo: while a new query is in flight, the previous results stay on screen.
  const results = createMemo(() => api.searchContacts(query()));
  const count = createMemo(() => results().length);

  // Split effect: the first function tracks, the second applies the side effect.
  createEffect(
    () => count(),
    (n, prev) => {
      if (prev !== undefined && n === 0) console.log("no results");
    },
  );

  const scrollY = createUIValue(0);
  const compact = toUI(() => query().length > 0); // a JS value, delivered with its commit
  const headerHeight = createUIMemo(() => {
    "worklet";
    // scrollY is a dependency only while not compact
    return compact() ? 56 : Math.max(56, 140 - scrollY());
  });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ height: headerHeight }}>
        <Text style={{ fontSize: 22 }}>Contacts</Text>
        <TextInput
          placeholder="Search by code"
          // runs on the UI thread before the text is drawn
          onChangeUI={chain(filter(/[A-Za-z0-9 ]/), upperCase)}
          onChangeText={setQuery}
        />
        <Show when={isPending(() => results())}>
          <Text>Updating…</Text>
        </Show>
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

// An async action; `refresh(results)` in ContactSearch would revalidate the search after it.
const archive = action(function* (id: string) {
  yield api.archiveContact(id);
});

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

- **One mental model, two threads.** UI values are read by calling them, like signals, but
  only inside worklets. JS can't read them synchronously; `toUI` and `toJS` cross over.
- **Style props take UI values directly.** The UI thread commits them; the JS commit leaves
  those keys alone.
- **Async stays in the JS graph.** The UI graph only handles synchronous per-frame values.
- **`<For>` is fine for short lists.** Long ones use `List` (docs/list.md).

---

## 11. Layer by layer

| Layer | Reused from RN | Ours | Status |
|---|---|---|---|
| Platform mounting | Fully | Nothing | |
| Bridgeless host, Hermes, JSI | Fully | Surface start and stop (`registerApp`, `RN$AppRegistry`) | Done |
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
| Routing | react-native-screens' native side | Native stack, native bottom tabs, a drawer, deep links (docs/navigation.md) | Partial: no file-based routing |

Layer notes:

- **Surfaces.** Native starts a surface with a root tag; `registerApp(appKey, App)` installs
  `RN$AppRegistry` and `RN$stopSurface` (`packages/renderer/src/surface.ts`), the globals RN's
  `AppRegistryBinding.cpp` calls, in place of React's `AppRegistry`.
- **Events.** The renderer registers Fabric's event handler and passes its `HostNode` as the
  instance handle, so events route straight to Solid handlers. Bubbling types run
  `on<Name>Capture` from the root down, then `on<Name>` back up, per RN's base view config;
  other types are direct. Native components with their own event types call
  `registerEventTypes` (`events.ts`); RN's view configs aren't read. There's no JS responder:
  presses, scroll views and switches are gestures (docs/gestures.md).
- **Expo modules.** Function-based modules work unchanged. View-based modules reuse the native
  view behind a Solid component. A module's React wrapper or hooks can't be used.
- **Routing.** File-based routing isn't built, nor is navigation as a Solid transition (keep the
  old screen until the new screen's data settles).

---

## 12. Prior art

- **NativeScript + Solid** (`@nativescript-community/solid-js`, via DOMiNATIVE): a mutable
  DOM-like model with no shadow tree. Case-sensitive event names and no native bubbling, so
  delegation doesn't work.
- **Rehax:** a thin C++ layer over native UI libraries with a SolidJS custom renderer. A
  readable reference for a mutable-handle binding.
- **Lynx (ByteDance):** a framework-agnostic engine with a main/background thread design. A
  credible alternative target to Fabric; no mature Solid port known.
- **Reanimated's C++:** the best example of a non-React writer committing to Fabric's shadow
  tree, and of layout animations at the mount layer (docs/transitions.md, "Background").
- **Jetpack Compose:** snapshot state and recomposition; its `Applier` is the reference design
  for renderer ops one layer down.
- **SwiftUI's attribute graph:** the closest native example of a fine-grained dependency graph.

---

## 13. Milestones

1. **M1, the pipeline.** One surface, `View`/`Text`, events, one `completeRoot` per flush. Done.
2. **M2, the renderer's native side.** One commit per task in the rendering step, sync flush for
   discrete events and layout reads. Done.
3. **M3, the UI graph.** `createUIValue`, `createUIMemo`, `toUI`, `toJS`, animations, UI-thread
   events, the worklet Babel check (docs/animated.md); gestures on RNGH (docs/gestures.md). Done,
   Android.
4. **M4, TextInput.** A UI-thread controller, native-owned text (docs/textinput.md). Done,
   Android.
5. **M5, lists.** A recycling `List` (docs/list.md). Done.
6. **M6, DX.** Metro config, fast refresh, error overlay, app template, Expo prebuild and
   modules, DevTools (docs/dx.md, docs/devtools.md). Done, Android.
7. **M7, ecosystem.** In progress. Done: a native stack, native tabs, a drawer and deep links
   (docs/navigation.md), `nativeComponent` for libraries' native views and `requireNativeView`
   for Expo modules' (docs/dx.md), transitions (docs/transitions.md), the component kit
   (docs/components.md), SVG (docs/svg.md), Skia (docs/skia.md), a bottom sheet
   (docs/bottom-sheet.md), unit tests for apps (docs/testing.md).

What to do next is the prioritized list at the end of docs/parity.md.

---

## 14. Renderer notes

What constrains the renderer's design.

- **React must never load.** `registerEventHandler` keeps a single callback, and `ReactFabric`
  registers its own as soon as it loads. RN's default environment setup installs React's
  `AppRegistry` and, in dev, LogBox, which renders a React surface on the first error. So the
  renderer has its own environment setup (`packages/renderer/src/setup.ts`) that keeps RN's
  polyfills and skips `AppRegistry`, LogBox and React DevTools. `pnpm check:bundle` fails if
  React's renderer gets into the example's bundle. React and Solid surfaces in one app are a
  non-goal.
- **RN 0.88's binding:** clone calls take children as a plain array
  (`passChildrenWhenCloningPersistedNodes`); `createChildSet` and `appendChildToSet` are
  deprecated. A rebuilt parent costs one JSI call, not 1 + N.
- **Colors.** Fabric parses color strings natively only behind `enableNativeCSSParsing`, so JS
  converts them with `@react-native/normalize-colors` (React-free). C++ reads the int as int64
  and masks it, so the renderer sends signed ARGB on both platforms.
- **Text nodes.** `@solidjs/universal`'s `normalize` creates new text nodes for every string in
  a mixed children array on each update. The renderer vendors the universal renderer
  (`packages/renderer/src/vendor`, see its README) with text reuse in the apply phase, as
  `@solidjs/web` does, until that's upstreamed.
- **Dev JSX props.** `@react-native/babel-preset` adds `__self` (the global object) and
  `__source` to every JSX element in dev. Passed to native as props, `__self` makes `RawProps`
  allocate until the OOM killer stops the app, so `setProperty` drops both.
- **A surface's new size.** When a surface's size changes, RN commits a clone of the root with
  the new layout constraints from Android's main thread (`SurfaceHandler::constraintLayout`).
  Fabric only updates the ShadowNodes JS holds for JS-thread commits, so the renderer's nodes
  keep the old layout. A later JS commit that changes no layout hands those clean nodes back;
  Yoga keeps the root clean and the old layout shows (a screen stuck shrink-wrapped).
  `ConstraintsHook` (`SolidNativeModule.cpp`) dirties the root of the first JS commit after the
  constraints changed.
- **Moves across parents.** Fabric's diff only matches children within one parent, so moving a
  committed node to another parent is `Remove` + `Delete` + `Create` + `Insert` of one tag, and
  Android runs every `Delete` last, deleting the view it has just created. React never reuses
  a tag across parents. The mount pipeline's `keepMovedViews` (`MountRewrites.h`) rewrites this
  into a move that keeps the native view (docs/transitions.md, decision 24). Moving a node to
  another surface throws.
- **Reordered children** are appended one by one: Yoga takes a same-length child list as clean
  when each child's style matches the old one at that index (docs/transitions.md, decision 16).
