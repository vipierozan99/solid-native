# Solid Native

A native layer for Solid 2.0 on React Native's bridgeless architecture (Fabric, JSI). See
[docs/architecture.md](docs/architecture.md) for the design, decisions and milestones.

**Status: M1 (Strategy A) in progress.** The renderer and scheduler work against a fake
Fabric binding in Node. They haven't run on a device yet.

## Layout

| Package | What it is |
|---|---|
| `packages/renderer` (`@solid-native/renderer`) | Solid universal renderer over `nativeFabricUIManager`: JS host-node mirror, one batched commit per flush, event routing, surface start/stop, JSX types. `./testing` exports `FakeFabric`. |
| `packages/core` (`@solid-native/core`) | `View`, `Text` (nested text becomes `RCTVirtualText`). |

JSX is compiled by `@solidjs/babel-plugin` with `generate: "universal"` and
`moduleName: "@solid-native/renderer"` (see `vitest.config.ts`; Metro will use the same config).

## Commands

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm typecheck
```

## How M1 works

- `HostNode` (`packages/renderer/src/host.ts`) mirrors each host element: children, current
  native props, pending prop diff, and the last ShadowNode built for it.
- Solid's renderer ops mutate mirrors and mark the node and its ancestors dirty. One
  microtask commit per Solid flush rebuilds only dirty paths: `createNode` for new nodes,
  `cloneNodeWithNewProps` / `cloneNodeWithNewChildren(AndProps)` for changed ones. Then
  `completeRoot` runs once. Clean subtrees keep their ShadowNode pointer, so Fabric's differ
  skips them.
- Discrete events (taps) flush and commit synchronously. Continuous ones (move, scroll,
  layout) wait for the microtask commit.
- `registerApp(appKey, App)` installs `RN$AppRegistry` / `RN$stopSurface`, the globals native
  calls to start and stop surfaces (`AppRegistryBinding.cpp`), replacing React's `AppRegistry`.

The tests in `packages/core/test/render.test.tsx` cover these behaviors: a tap clones exactly
the changed path, sibling subtrees are shared by pointer, same-tick writes produce one commit,
`For` and `Show` work, and an async refetch keeps the old tree until it settles, then commits once.

## Findings so far

- **RN 0.88 binding:** clone calls accept children as a plain array, and `createChildSet` /
  `appendChildToSet` are deprecated. A rebuilt parent costs one JSI call, not 1 + N.
- **Colors:** Fabric parses color strings natively only behind `enableNativeCSSParsing`, so
  JS converts them with `@react-native/normalize-colors` (React-free). C++ reads the int as
  int64 and masks it, so the renderer sends signed ARGB on both platforms.
- **One event handler per runtime:** `registerEventHandler` keeps a single callback. Anything
  that loads `ReactFabric` (LogBox, React islands) would steal it. Needs a shared dispatcher
  before React and Solid surfaces can coexist.
- **Text node churn (known gap):** `@solidjs/universal`'s `normalize` creates new text nodes
  for every string in a mixed children array on each update. `<Text>Count: {n()}</Text>`
  therefore recreates both raw texts instead of updating one prop. The DOM renderer reuses
  them. A single template string updates in place. Fix upstream or in our own `insert`.
- **Solid 2.0 shipped** (2.0.4) since the architecture notes were written: `For` passes the
  item as a value in keyed mode (the notes' sketch calls `contact()`). The universal renderer
  moved to `@solidjs/universal`, and renderers now own their JSX types.

## Next (rest of M1)

1. Example app: bridgeless RN app whose entry calls `registerApp`, with Metro + Babel config
   for the Solid transform. First on-device run of the counter and list.
2. Check, on device, that one Solid flush produces one mount per task (architecture §9.2).
3. `Pressable` (port Pressability) so demos stop using raw touch events.
4. Profiling baseline to compare against M2's C++ binding.
