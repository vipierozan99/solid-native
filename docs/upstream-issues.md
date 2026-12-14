# Upstream issues

Drafts of issues to file with upstream projects, for bugs this repo works around. Not published
on the docs site.

## React Native: `AnimatedPropsRegistry` drops removed props

Not filed, and no longer needed: RN 0.89's registry keeps the null in both merges
(`mergeAnimatedRawProps`, tested by `nullResetsArePreservedInPendingProps`). Worked around by
`RESET_VALUES` (docs/transitions.md, decision 11) while Expo apps are on 0.88.

> **Title:** AnimatedPropsRegistry: a null for a removed prop is lost when merged into a pending
> entry
>
> `AnimatedPropsRegistry::update` merges each update's raw props into the surface's pending map
> with `folly::dynamic::merge_patch`. `merge_patch` follows RFC 7386: a null *deletes* the key
> from the target instead of storing the null. The pending map is drained only on React commits.
> So when an animation backend sends `{opacity: null}` to say "the animated value no longer owns
> opacity", and a pending entry for that node already exists, the key disappears from the
> pending entry. The main map keeps the stale animated value, and the next React commit
> re-applies it.
>
> **Repro:** animate `opacity` through the backend, then send null for it before a React commit
> drains the pending map. The view keeps the animated opacity after the next commit.
>
> In RN 0.88.1 that's `AnimatedPropsRegistry.cpp` line 48 (`currentRawProps->merge_patch`). The
> drain at line 86 is fine: there, deleting the key from the main map is what the null means.
>
> **Fix:** merge into the pending entry with a strategy that keeps nulls
> (`mergeDynamicProps(..., NullValueStrategy::Override)`, already used for raw props on
> Android), or apply the pending entry's nulls to the main map when draining.
