# Devtools plan

Not built. What a Solid component tree and Solid-specific tools in RN DevTools could look like,
on top of what docs/devtools.md describes.

## What Solid 2 gives tools

Solid 2 builds devtools hooks in, instead of leaving them to an extension:
- `OBSERVE` (every build): `diagnostics.subscribe(listener)` for the dev warnings as records
  (code, severity, message, owner path), `ownerPath(subject)` for the component path of an
  owner or signal (the Elements tab's `component`), `exclude(owner)` so a tool's own UI isn't
  reported.
- `DEV` (dev build): `getChildren`, `getSignals`, `getParent`, `getSources` and `getObservers`
  walk the owner and dependency graph, `setSignal` writes a signal, and `hooks` notify on
  changes.
- `@solidjs/signals/attribution`: the "why did this run" engine. `why(scope)` is a memo's or
  effect's re-run history, `subscriptions(scope)` its current dependencies; it records
  interactions (a tap, its writes, the scopes that re-ran, the commit), waterfalls, held writes
  and per-write costs (`costs`, `feedback`). The production build gets an inert copy.

React's tools can say a component rendered, and that its hooks changed. With these, ours can
say which signal a native prop reads, which write changed it, which tap made that write, and
what each step cost. That's where the plan below puts us ahead.

## Plan

Where we're ahead of React DevTools, or can be, because each native prop is bound to the
signals it reads:

1. **Where a value comes from, in the Elements tab.** Select a view, pick an attribute or a
   style property, and see what drives it: `style.opacity` ← `isPending(results)` in `<Search>`
   ← `query` ← last written by `onChangeText`, with each step's source location and a jump to
   it in Sources. Built on `subscriptions` and `why`, and on the renderer recording which
   effect sets each prop. React has no equivalent: a prop comes from a whole re-render.
2. **A component tree, with signals.** Solid's owner tree: components, their props, their
   signals and memos with live values, editable with `DEV.setSignal`. An edit changes only the
   native props that read it, at once. Selecting a component outlines its views. Two ways to
   show it:
   - **(b) In the Components tab**, by answering React DevTools' protocol from the app (the
     tab's backend talks over the `__FUSEBOX_REACT_DEVTOOLS_DISPATCHER__` binding): signals and
     memos where React shows hooks. Reuses a UI people know; the protocol is React DevTools'
     internal one and changes with its versions, so each RN upgrade needs checking. The
     Profiler stays hidden: Solid has no re-renders to time.
   - **(c) A Solid tab of our own**, registered in the page as the Elements panel is, over the
     same handler and global. Ours to shape (the dependency graph, items 1 and 3 in one place),
     but its UI is ours to build.
3. **An interaction timeline, in place of a render profiler.** For each tap or keystroke: the
   writes it made, the scopes that re-ran and why, the requests and async holds it waited on,
   and the native commit, with costs, from the attribution engine's interaction records. React's
   Profiler times renders; this explains cause and effect.
4. **Solid's warnings in the tree**: the node a warning concerns, marked in the Elements tab.
5. **Signals kept across an edit.** Fast refresh already swaps a component in place and keeps
   its parent's state. Owner names are stable, so an edited component's signals could keep their
   values too, where React Refresh keeps state only when the hooks match.

To measure, not assume: bundle size without React and its reconciler (the release bundle is
2.1 MB today, with no React baseline taken), and time to first frame against a React app.
