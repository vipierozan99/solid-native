# Solid Native: Architecture Notes

A native layer for Solid 2.0, equivalent to React Native, built exclusively on the bridgeless architecture (Fabric, JSI, fbjni). These notes capture the architecture analysis, the decisions reached, the open risks, a sketch of the user-facing API, and a layer-by-layer plan for an RN + Expo-like developer experience.

> Status note: Solid 2.0 is still in beta (2.0.0-beta.x as of late September 2026). Core API names used below (async memos, split effects, `Loading`, `isPending`, generator `action`, `refresh`) reflect the betas and may still change. Everything under `@solid-native/*` is the hypothetical API of this project.

---

## 1. Goals

- Bring Solid 2.0's fine-grained reactivity and async reactive graph (pending states, transitions, no tearing) to native UIs.
- Reuse as much of React Native's new architecture as possible: Hermes, JSI, TurboModules, the C++ Fabric core, and platform mounting.
- Animations, gestures, and input handling must be first-class and run on the UI thread.
- Eventually match the RN + Expo developer experience: project generation, native modules, dev client, fast refresh, routing, OTA updates, builds.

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

**Platform glue.** iOS applies `ShadowViewMutation`s (create, insert, remove, update props, update layout) to `RCTComponentView`s on the main thread. Android serializes mutations into mount items that cross into Java via fbjni; `FabricUIManager` applies them inside a Choreographer frame, still using `ViewManager` classes to set props. No React knowledge here.

**Bridgeless host.** Owns the Hermes runtime, the JS thread, and a `RuntimeExecutor`. Installs the JSI bindings, loads the bundle, starts surfaces. No bridge, no batched JSON; direct C++ calls into the VM.

**C++ Fabric core.**
- Host elements are immutable `ShadowNode`s; `ShadowNodeFamily` is the stable identity across clones.
- An update clones the node and every ancestor up to the root, then commits a new root.
- A commit runs Yoga layout and diffs old vs new tree to produce mutations.
- `MountingCoordinator` hands mutations to the platform on the main thread.
- Events: native event → node's `EventEmitter` → queue → a JS handler registered by the renderer, with an opaque "instance handle" the renderer supplied at node creation.

**JSI binding (`nativeFabricUIManager`).** React's actual contact surface. Persistent-tree shaped: `createNode`, `cloneNodeWithNewProps`, `cloneNodeWithNewChildren`, `createChildSet`, `appendChildToSet`, `completeRoot`, `registerEventHandler`, measurement calls.

**JS.** `ReactFabric` is a React reconciler host config in persistent mode, driving the binding. Everything in `Libraries/` sits on top.

---

## 3. The core tension

Fabric is a **persistent, immutable tree** designed for React's concurrent model: build the next tree while the current one stays mounted, then swap atomically.

Solid is a **fine-grained mutator with no reconciler**: "set prop X on node N", "insert A before B".

A naive mapping (one Fabric commit per Solid mutation) costs O(depth) cloning plus a full commit per write. The fix is to use Solid's batching: collect writes, and at each Solid flush turn the dirty set into **one Fabric commit**.

---

## 4. Integration strategy

### Strategy A: JS-side mutable mirror, stock binding

- One lightweight JS node per host element: current ShadowNode ref, parent, children, pending props.
- Solid's universal renderer (`createRenderer`: `createElement`, `setProperty`, `insertNode`, `removeNode`, ...) mutates mirrors and marks them dirty.
- At flush: walk dirty nodes, clone upward (deduplicating shared ancestors), call `completeRoot` once.
- **Pros:** zero C++, same API React uses, survives upgrades reasonably well.
- **Cons:** many JSI crossings per flush; reimplements about half of ReactFabric's host config in JS.

### Strategy B: custom C++ JSI binding with mutable handles

- Own host object; a node handle is a `ShadowNodeFamily`.
- `setProps(h, partial)`, `insertBefore(parent, child, ref)`, `remove(h)` enqueue in C++.
- `flush()` performs a single `ShadowTree::commit`, cloning all affected paths in one pass (the same multi-node clone technique Reanimated uses).
- **Pros:** Solid-shaped API (a mini DOM), far fewer JSI calls, best performance ceiling.
- **Cons:** depends on internal C++ APIs that churn between RN versions.

### Decision

Prototype with **A** to learn the model, then move to **B**.

---

## 5. Should fine-grained reactivity go further down the stack?

### Findings

- **Fabric's diff is already cheap.** Unchanged subtrees are shared by pointer; the Differentiator short-circuits on pointer equality. Diff cost scales with changed paths × depth, not tree size.
- The real costs are usually **JSI crossings, prop conversion, cloning, and Yoga**. Removing the diff alone buys less than expected. Profile before rebuilding.
- **Layout limits granularity.** A text change can resize its parent and shift siblings. The mutation list must include frame changes, which only layout can produce. Realistic fine-grained pipeline = Solid's exact ops + Yoga's changed frames (Yoga is already incremental via dirty flags).

### Options considered (least to most radical)

1. **Emit mutations directly, keep the immutable tree.** Skips diffing but requires forking `MountingCoordinator` (private C++). Modest payoff.
2. **Mutable native tree with an applier.** Compose-style `Applier` (insert, remove, move, update). Loses immutability's benefits: safe concurrent reads, lock-free off-thread layout, multi-version trees. Solid 2.0 helps: it holds effects until async settles, so atomic batch application (double buffering or locks) may be enough.
3. **Native signals.** Reactive graph in C++ or the UI-thread worklet runtime, bound directly to view props. Big payoff for animations and gestures; costly as a general model (two graphs to keep consistent, async semantics need a native counterpart).
4. **Skip the shadow tree.** Drive platform views directly (NativeScript-style). UIKit is main-thread-only; loses RN's shared C++ core.

### Decision

- Keep **Fabric's immutable tree for mounting** (platform layer is the most expensive part to rebuild, and it's fine as-is).
- Use the **Strategy B mutable-handle binding**: precise ops, one commit per flush.
- Add a **UI-thread reactive graph only for animation, gesture, and input-transform values** (section 6).
- Don't rewrite to a mutable tree unless profiling shows the diff is the bottleneck.

---

## 6. UI-thread reactive graph (animations and gestures)

### What Reanimated proves

- **Layout props are animatable from the UI thread.** Reanimated clones affected shadow nodes with new values, commits from the UI thread, runs Yoga there, and mounts in the same frame. Cost: a commit plus Yoga per frame, so transforms remain the smooth default.
- **Non-layout props** (transform, opacity, colors) take a fast path: written straight to native views, skipping the shadow tree.
- **Commit hook.** A registry holds the latest animated props and re-applies them to every JS commit, so a JS commit carrying stale values doesn't snap animations back.
- **It's already a reactive graph.** Shared values are observable cells; `useDerivedValue` / `useAnimatedStyle` register mappers (inputs → outputs). Dirty mappers run once per frame in dependency order.
- (Entering/exiting, layout and shared transitions are a separate system: docs/transitions.md.)

### How it differs from what Solid would offer

| | Reanimated mappers | Solid-native UI graph |
|---|---|---|
| Granularity | Whole style object recomputed and diffed | One derivation per prop |
| Dependencies | Captured from worklet closure (static) | Dynamically tracked from actual reads |
| Lifecycle | React hooks | Solid owner tree |
| Async | None | None (async stays in the JS graph) |

### Plan

1. Build on the standalone **worklets runtime** (`react-native-worklets`, split out of Reanimated 4) instead of writing a UI-thread JS runtime.
2. **Per-prop derivations with Solid-style dynamic tracking**, implemented natively on the UI runtime.
3. **Split outputs per frame:** non-layout props → direct view writes; all layout props from that frame → one shadow-tree commit.
4. **Commit hook** re-applying the latest UI-thread values to every JS commit.
5. The **JS-thread Solid graph remains the source of app state**. The UI graph handles only animation, gesture, and input-transform values, with an explicit, narrow boundary (`toUI`, `toJS`).

*Spike result (docs/ui-thread-spike.md):* items 1, 3 and 4 work today in a React-free app. RN 0.88's C++ `AnimationBackend` already splits each frame's mutations into direct view writes and one layout commit, and its commit hook keeps UI values over our JS commits. Worklets run React-free with one Metro redirect. It needs two RN feature flags (`useSharedAnimatedBackend`, `cxxNativeAnimatedEnabled`). Same-frame delivery of JS-provided values (§9.1) holds if the renderer pushes them right after its commit. *Built (docs/animated.md):* `@solid-native/animated` has `createUIValue`, `createUIMemo` (dynamic tracking), `toUI`, and UI values in style props, on that backend; the per-prop split is per key. Non-layout props first went straight to views; the benchmark against Reanimated showed Android's bookkeeping for direct writes costing 15% of the main thread at 800 animated views, so every UI update is now committed to the shadow tree, as Reanimated does.

---

## 7. Text input: UI-thread transforms

### The problem in RN today

Controlled `TextInput` is a long-standing weak spot. Native applies the keystroke immediately, before JS sees it. If JS transforms the value (uppercase, masking, stripping, length limits), the user briefly sees the raw character, and the cursor can jump. RN's event counter prevents stale overwrites during fast typing but not the flash-then-correct effect. The common advice is uncontrolled inputs or native masking libraries.

Synchronous commits for discrete events prevent making this *worse*, but can't fix it: the native edit has already happened.

### Decision

- **`format` runs on the UI thread**, synchronously inside the native text-change callback, before the text is displayed. Users write it as a JS worklet; the untransformed value is never shown.
- Model the input's text as **native-owned**: native writes, Solid reads. JS writes are explicit commands (`setText`, `setSelection`), not a continuous controlled-value loop.

---

## 8. Solid 2.0 async model and Fabric

- Solid 2.0 holds effects until async derivations settle: natural commit boundaries, no tearing.
- Fabric's persistent tree is the right substrate for "show the old UI, prepare the new one, swap atomically".
- With Strategy B, each settled batch applies as one atomic commit, so a transition maps to one `ShadowTree::commit`.
- **Synchronous reads need a sync flush path:** `measure` and layout reads right after mount (the equivalent of React's `useLayoutEffect`).
- **Discrete events** (taps, key presses) should flush synchronously.

---

## 9. Known holes and risks

1. **JS/UI boundary timing.** JS values mirrored into the UI graph must be delivered *with* the commit carrying related props and applied atomically at mount, or you get one frame of inconsistency. UI → JS is always async; the API must make that obvious. *Checked on Android (docs/ui-thread-spike.md, "Same frame"):* pushing the value through RN's `AnimationBackend` during the task races the commit, and loses by a frame whenever the task runs long. Pushing it from the renderer's rendering update, right after its commit, mounts both together every time. On Android the push must use raw props or layout props, because typed non-layout props don't reach the view.
2. **Event loop alignment.** Bridgeless RN runs task → microtasks → "update rendering" (mount). Solid 2.0 flushes on microtasks. Every Solid flush for a task should produce at most one commit, landing in the rendering step. Otherwise one tap can mount twice. *Done in M2's first step:* the renderer's C++ module queues the commit with `RuntimeScheduler::scheduleRenderingUpdate`, so a task commits once, after its microtasks; discrete events run Solid's work synchronously but leave the commit to that step, and `measure` commits pending changes first (device-bringup.md, step 5). So the rule is one commit per task unless code reads layout with changes pending, as forcing layout does in a browser. `measure` on a node that has left the tree doesn't call back, as with React's host instances (Fabric would report zeros).
3. **Worklet closures and tracking.** Worklets can't close over arbitrary JS objects; a JS signal read inside a worklet doesn't exist on the UI runtime. Needs a separate tracking implementation and a **compile-time error** when a JS signal is captured in a worklet.
4. **Ownership across runtimes.** Disposing a Solid owner must tear down its UI-thread derivations, gestures, and running animations. Cleanup is async, so UI-side writes must verify the target node still exists.
5. **Pending trees and node identity.** During a transition, nodes of the new branch may exist in JS but not in a committed tree. Animation targets bind to node families and start only after the node's first commit mounts.
6. **Lists.** The biggest single chunk of work. `<For>` assumes stable identity per item; native virtualization recycles cells (identity per cell, items rebind). Needs a dedicated recycling list primitive.
7. **Private C++ API churn.** The binding and commit hook depend on Fabric internals. Pin RN versions; run CI against nightlies.
8. **Ecosystem and tooling.** Native modules and native sides of libraries work unchanged; anything shipped as React components doesn't. HMR, error overlays, and a component inspector all need building. React islands in separate surfaces are possible later but not a design goal.

---

## 10. User code sketch

### Screen: search, async data, derived state, effects, UI-thread input transform, collapsing header

```tsx
import {
  createSignal, createMemo, createEffect, action, refresh,
  isPending, Loading, For, Show,
} from "solid-js";
import { View, Text, TextInput, ScrollView } from "@solid-native/core";
import {
  createUIValue, createUIMemo, toUI, toJS,
  withSpring, createPanGesture,
} from "@solid-native/animated";
import { haptics } from "@solid-native/haptics";

export function ContactSearch() {
  // JS-thread state
  const [query, setQuery] = createSignal("");

  // Async derivation: a memo that returns a promise.
  // While a new query is in flight, the previous results stay on screen.
  const results = createMemo(() => api.searchContacts(query()));

  // Sync derivation on top of async data
  const count = createMemo(() => results().length);

  // Split effect: first function tracks, second applies the side effect
  createEffect(
    () => count(),
    (n, prev) => {
      if (prev !== undefined && n === 0) haptics.warning();
    }
  );

  // UI-thread state and derivations
  const scrollY = createUIValue(0);
  const compact = toUI(() => query().length > 0); // JS value, delivered with the commit

  const headerHeight = createUIMemo(() => {
    "worklet";
    // Dynamic tracking: scrollY is only a dependency when not compact
    return compact() ? 56 : Math.max(56, 140 - scrollY());
  });

  return (
    <View style={{ flex: 1 }}>
      {/* Layout prop driven from the UI thread: batched into one commit per frame */}
      <View style={{ height: headerHeight }}>
        <Text style={{ fontSize: 22 }}>Contacts</Text>
        <TextInput
          placeholder="Search by code"
          // Runs synchronously in the native text-change callback,
          // so the raw keystroke is never displayed
          format={(text) => {
            "worklet";
            return text.toUpperCase().replace(/[^A-Z0-9 ]/g, "");
          }}
          onChangeText={setQuery}
        />
        <Show when={isPending(() => results())}>
          <Text>Updating…</Text>
        </Show>
      </View>

      <Loading fallback={<Text>Loading contacts…</Text>}>
        <ScrollView onScrollUI={(e) => { "worklet"; scrollY.set(e.contentOffset.y); }}>
          <Text>{count()} results</Text>
          <For each={results()}>
            {(contact) => <SwipeRow contact={contact()} />}
          </For>
        </ScrollView>
      </Loading>
    </View>
  );
}
```

### Row: gestures, springs, UI → JS hop, async action

```tsx
const archive = action(function* (id: string) {
  yield api.archiveContact(id);
  refresh(results); // revalidate the async memo
});

function SwipeRow(props: { contact: Contact }) {
  const x = createUIValue(0);
  const archiveOnJS = toJS((id: string) => archive(id)); // explicit async hop

  const pan = createPanGesture({
    onUpdate: (e) => { "worklet"; x.set(e.translationX); },
    onDeactivate: (e) => {
      "worklet";
      if (e.translationX < -120) {
        x.set(withSpring(-400));
        archiveOnJS(props.contact.id);
      } else {
        x.set(withSpring(0));
      }
    },
  });

  // Non-layout props: fast path, written straight to the native view
  const opacity = createUIMemo(() => {
    "worklet";
    return 1 - Math.min(1, Math.abs(x()) / 300);
  });

  return (
    <GestureDetector gesture={pan}>
      <View style={{ transform: [{ translateX: x }], opacity }}>
        <Text>{props.contact.name}</Text>
      </View>
    </GestureDetector>
  );
}
```

### API principles shown

- **One mental model, two threads.** UI values are read by calling them (`scrollY()`), like signals, but only exist inside worklets. JS can't read them synchronously. `toUI` and `toJS` are the only doors between graphs.
- **Style props accept UI values directly.** The renderer sorts layout props into the per-frame commit and non-layout props onto the fast path; the user never picks.
- **Async stays in the JS graph.** The UI graph only handles synchronous per-frame values (contains holes 1 and 5).
- **`<For>` is demo-only for lists.** Production uses the recycling list primitive (hole 6).

---

## 11. Layer-by-layer plan for an RN + Expo-like experience

### Reuse vs rebuild summary

| Layer | Reuse | Rebuild / write |
|---|---|---|
| Platform mounting (iOS/Android) | Fully | Nothing |
| Bridgeless host, Hermes, JSI | Fully | Surface startup entry for Solid |
| C++ Fabric core | Fully | Mutable-handle JSI binding, commit hook |
| TurboModules / native modules | Fully | Nothing |
| JS renderer | Nothing | Solid universal renderer + flush scheduler |
| Core components | Native views and view configs | All JS component wrappers |
| Animation / gestures | Worklets runtime, native gesture recognizers | Solid-semantics UI graph, gesture API |
| Expo Modules (function-based) | Mostly | Audit for React imports |
| Expo Modules (view-based) | Native views | Solid wrappers |
| Tooling | Metro, Hermes debugger, Babel | Solid transform config, HMR, error overlay, inspector |
| Project tooling | Prebuild concept, config plugins | CLI, templates, dev client UI |
| Routing | Native stack views (react-native-screens native side) | File-based router |

### Layer 1: Platform glue

- Reuse RN's mounting managers, component views, and `ViewManager`s unchanged.
- Only add native code for new component types (e.g. the recycling list) or where UI-thread text transforms need a hook into `TextInput`'s change callback.

### Layer 2: Bridgeless host and surfaces

- Reuse `ReactHost` / `RCTHost`, `ReactInstance`, Hermes.
- Provide a Solid surface runner: native starts a surface with a root tag → `render(App, rootTag)`; surface stop → dispose the root. (The JS entry point for surface startup has shifted across RN versions; check the target version.)
- Consider thin native wrappers so app code instantiates "Solid hosts" without React-named APIs.

### Layer 3: C++ binding

- Strategy B host object: `createNode`, `setProps`, `insertBefore`, `remove`, `flush`, `measure`, event handler registration.
- Solid node object passed as the instance handle so events route directly into Solid handlers.
- Map discrete event priority → synchronous Solid flush.
- Commit hook + animated-props registry for UI-thread values.
- Pin RN version; CI against nightlies.

### Layer 4: JS renderer and scheduler

- Solid universal renderer (`babel-preset-solid` with universal output) targeting the binding.
- Flush scheduler aligned with RN's event loop: at most one commit per task, in the rendering step.
- Sync flush path for layout reads and discrete events.
- Owner disposal propagates to UI-thread resources.

### Layer 5: Core component library (`@solid-native/core`)

- `View`, `Image`, `Pressable` (RN's press state machine, driven by an RNGH tap instead of the JS responder: docs/gestures.md).
- `Text` with nested virtual text and ancestor context.
- `TextInput` with UI-thread `format` and native-owned text.
- `ScrollView` with UI-thread scroll events, a Native gesture in RNGH's arbitration, `keyboardShouldPersistTaps` and `keyboardDismissMode`.
- Recycling list primitive.
- `Modal`, `KeyboardAvoidingView`, `SafeAreaView`, `Switch`, `ActivityIndicator`, `StatusBar`, `RefreshControl` (docs/components.md).
- Style system: StyleSheet-compatible object styles; UI values accepted in style props.

### Layer 6: Animation and gestures (`@solid-native/animated`)

- UI graph on `react-native-worklets`: `createUIValue`, `createUIMemo`, `toUI`, `toJS`, `withSpring`, `withTiming`, `withDecay`.
- Layout vs non-layout prop routing per frame.
- Gestures: `@solid-native/gestures`, a Solid API over react-native-gesture-handler's native recognizers, which core's built-ins use too (docs/gestures.md).
- Entering/exiting, layout and shared transitions: docs/transitions.md (Android so far).
- Babel plugin: worklet transform + compile-time error when a JS signal is captured in a worklet.

### Layer 7: Native modules (Expo Modules API)

- TurboModules work as-is from any JS.
- Expo Modules API (Swift/Kotlin DSL) produces JSI modules; function-based modules (haptics, file system, secure store, etc.) are plain functions on the JS side and should work largely unchanged. **Audit:** some JS entry points import React (hooks, view helpers).
- View-based modules (image, video, camera): reuse native views; write Solid component wrappers over the same native component names.
- Offer `@solid-native/*` re-exports that strip React dependencies where needed.

### Layer 8: Developer tooling

- **Metro** with Solid Babel config, resolver setup, worklets plugin.
- **Fast refresh:** adapt solid-refresh to Metro's HMR protocol.
- **Debugging:** Hermes + Chrome DevTools protocol works as-is.
- **Error overlay:** a LogBox equivalent written in Solid.
- **Inspector:** element tree from the renderer's node mirror; later, a DevTools panel showing the reactive graph (signals, memos, owners, pending states).
- **Testing:** JS-level renderer tests against a fake binding; device tests via Maestro/Detox (framework-agnostic).

### Layer 9: Project tooling (the Expo experience)

- **CLI** (`create-solid-native-app`) with templates.
- **Continuous native generation:** generate `ios/` and `android/` from app config + config plugins. Expo config plugins are Node code and framework-agnostic; evaluate reusing the Expo prebuild pipeline directly.
- **Dev client:** native side of a development build (bundle loading, dev menu) is largely reusable; the launcher UI is an RN app and would need a Solid version.
- **OTA updates:** expo-updates' native bundle loading is framework-agnostic; evaluate direct reuse.
- **Builds:** EAS-style cloud builds operate on native projects and should work if prebuild output is standard.

### Layer 10: Routing

- File-based router in Solid (layouts, stacks, tabs, deep links, typed routes).
- Reuse react-native-screens' native stack/tab views via Solid wrappers for native transitions and gestures.
- Integrate with Solid 2.0 transitions: navigation as a transition, old screen stays until the new screen's async data settles (or show `Loading`).

---

## 12. Prior art

- **NativeScript + Solid** (`@nativescript-community/solid-js`, via DOMiNATIVE): mutable DOM-like model, no shadow tree. Event pain: case-sensitive event names and no native bubbling, so delegation doesn't work.
- **Rehax:** thin C++ abstraction over native UI libraries, JS interpreter bindings, SolidJS custom renderer. Readable reference for Strategy B.
- **Lynx (ByteDance):** framework-agnostic engine with a multithreaded (main/background) design. A credible alternative target to Fabric; no mature Solid port known.
- **Reanimated C++ internals:** best existing example of a non-React writer committing to Fabric's shadow tree. Read its commit hooks before writing Strategy B.
- **Jetpack Compose:** snapshot state + recomposition; the `Applier` interface is the reference design for "renderer ops one layer down".
- **SwiftUI attribute graph:** closest native example of a fine-grained dependency graph.

---

## 13. Milestones

1. **M1, prove the pipeline (Strategy A).** One surface, `View`/`Text`, events via own dispatcher, one batched `completeRoot` per flush. Counter + list update correctly.
2. **M2, C++ binding (Strategy B).** Mutable handles, single commit per flush, event loop alignment, sync flush for discrete events and layout reads. Profile against M1.
3. **M3, UI graph.** Worklets-based `createUIValue`/`createUIMemo`, non-layout fast path, layout batching, commit hook. Swipe row + collapsing header demo. *Built on Android (docs/animated.md): the graph, `toJS`, timing and spring animations, colors, UI-thread scroll and touch handlers, and the §9.3 Babel check; gestures since moved to RNGH (docs/gestures.md). Collapsing header, drag and swipe-row demos run on the emulator; iOS unbuilt.*
4. **M4, TextInput.** UI-thread `format`, native-owned text. *Built on Android (docs/textinput.md): `TextInput` in core with commands, `format` run on the UI thread in the change event and written back before the next frame; the raw keystroke was never drawn on the emulator. iOS unbuilt.*
5. **M5, lists.** Recycling list primitive. *Built (docs/list.md): `List` in core, plain Solid over `ScrollView`, recycling row slots between two spacers, measured or fixed heights, `onEndReached`, `scrollToIndex`. Checked on the Android emulator.*
6. **M6, DX.** Metro config, fast refresh, error overlay, CLI template, Expo prebuild and modules (docs/dx.md).
7. **M7, ecosystem.** Expo module audit and wrappers, router, dev client. Started: a native stack on react-native-screens (docs/navigation.md) and `nativeComponent` for libraries' native views, `requireNativeView` for Expo modules' (docs/dx.md).

### Next: what stands between us and RN/Expo's DX

Where we are (December 2026), on Android: the edit loop (Metro, fast refresh, the error
overlay) is at parity, and DevTools is ahead in places (an Elements tab RN doesn't have). The
gaps are breadth, most important first:

1. **iOS.** Never built. Half the users, Expo's DX assumes it, and the riskiest unknown: the
   C++ binding, the commit scheduling and the UI-thread graph were made and checked on Android.
2. **Packages on npm, and `create-solid-native --expo`.** A two-minute first run, as
   `create-expo-app` gives; no `vendor/` tarballs.
3. **The basic component kit.** Done on Android (docs/components.md): `Image`,
   `SafeAreaView`, `Modal`, `Switch`, `ActivityIndicator`, `StatusBar`,
   `KeyboardAvoidingView`, `RefreshControl` and `Keyboard`, over views RN ships. Left:
   `ImageBackground`, `Image.getSize`, and the small APIs (`Alert`, `Linking`, `Dimensions`).
4. **Routing.** Tabs and deep links on react-native-screens, then a file-based layer, with
   navigation as a Solid transition (the old screen stays until the new one's data is in).
5. **Ecosystem wrappers** for what people reach for and is React-only: gestures (pinch, rotate,
   composed), SVG, bottom sheets.
6. **DevTools' Solid tools** (docs/devtools.md, "Plan"): where a value comes from, a component
   tree with signals, an interaction timeline.
7. **Testing.** A small testing library over the fake Fabric binding, and a Maestro recipe.

Not tried yet: a physical device, store builds (EAS or Gradle), OTA updates, `expo-dev-client`.
