# List: a recycling list

`List` and `SectionList`, in `@vipierozan99/solid-native-core` (`src/list.tsx`,
`src/section-list.tsx`), render only the rows on and near the screen and reuse their views as
you scroll. They're plain Solid on top of `ScrollView` and `View`, with no native code. Checked
on the Android emulator; iOS isn't built.

## API

```tsx
import { List, type ListHandle } from "@vipierozan99/solid-native-core";

let list!: ListHandle;
<List
  each={items()}
  key={(item) => item.id}
  estimatedItemHeight={64}
  onEndReached={loadMore}
  ref={(handle) => (list = handle)}
  style={{ flex: 1 }}
>
  {(item, index) => <Row title={item().title} />}
</List>;

list.scrollToIndex(500);
```

- **`item` and `index` are accessors that change over the row's life**, because rows are
  recycled: a slot shows one item, then another as you scroll. Read them where they're used (in
  JSX, in memos), never once at the top of the row. This is the opposite of Solid 2's `<For>`,
  whose item is a plain value because a `For` row lives with its item.
- `itemHeight`: every row's exact height. Without it, rows are measured as they appear; rows not
  measured yet count as the average of those measured, or `estimatedItemHeight` (default 48).
- `key`: identifies an item's measured height when items move. Defaults to the item itself.
- `overscan`: how far beyond the screen to render, in dp, on each side. Defaults to one screen.
- `onEndReached`: called once per length of `each`, when the end comes within
  `onEndReachedThreshold` dp (default 400).
- `ListHandle`: `scrollToIndex(index, animated?)`, `scrollToOffset(offset, animated?)`,
  `scrollToEnd(animated?)`, not animated by default; or FlatList's object forms, animated by
  default, with `viewPosition` (0.5 centers the row) and `viewOffset`.

FlatList's other props, under Solid names where they take JSX:

| FlatList | List |
| --- | --- |
| `horizontal`, `numColumns`, `columnWrapperStyle`, `inverted`, `stickyHeaderIndices`, `maintainVisibleContentPosition`, `viewabilityConfig`, `onViewableItemsChanged` | The same. With `horizontal`, sizes are widths. Sticky rows: vertical, one column, not inverted |
| `ListHeaderComponent`, `ListFooterComponent`, `ListEmptyComponent` | `header`, `footer`, `empty` (JSX) |
| `ItemSeparatorComponent` | `separator={(index) => …}`, rendered inside the row before it |
| FlashList's `getItemType` | `itemType` |
| `refreshControl`, or `onRefresh` and `refreshing` | The same; `onRefresh` makes a default `RefreshControl` |
| Scroll and momentum callbacks, `scrollEnabled` | The same, on its ScrollView |
| Reanimated's scroll handler | `onScrollUI`, a worklet on the UI thread |

`horizontal`, `numColumns`, `inverted`, `itemType` and whether there are sticky rows are read
once, when the list is made.

### SectionList

```tsx
<SectionList
  sections={[{ key: "a", title: "A", data: ["a1", "a2"] }, …]}
  sectionHeader={(section) => <Text>{section().title}</Text>}
  separator={(index, section) => <Divider />}
  stickySectionHeaders
  ref={(h) => h.scrollToLocation({ sectionIndex: 1, itemIndex: 0 })}
>
  {(item, index, section) => <Row item={item()} />}
</SectionList>
```

It's a `List` of the sections flattened into header, item and footer rows (`sectionFooter`), with
`itemType` set to the kind. `stickySectionHeaders` defaults to false, as RN's on Android.
Separators go between a section's items only; `onViewableItemsChanged` reports items only.

### Row types

With `itemType`, a row is only recycled into rows of its own kind, and sizes are estimated per
kind. `children` can then read the kind once, untracked (`untrack(item)`), and build that kind's
views. That's how SectionList is built.

## Give it a size

The list renders the rows within its own size, so it needs one: `flex: 1` in a parent that has a
size, or a fixed height. Inside a `ScrollView` on the same axis it has none: it grows to hold every
row and renders them all. Put what should scroll with it in `header` and `footer` instead. Dev
warns when a list is laid out taller than one and a half screens (`SN_LIST_NOT_VIRTUALIZED`,
docs/diagnostics.md).

## How it works

The list is a `ScrollView` holding a top spacer, the rendered rows and a bottom spacer, whose
heights stand for the rows not rendered. Offsets are a prefix sum over measured or estimated
heights; a binary search finds the rows for a scroll position.

- **Slots.** A row's views belong to a slot, and slots are reused. When the window moves, a slot
  whose row is still in it keeps it; the others, farthest first, take the incoming rows by
  changing their `index` signal, so only the props that read the item update. No views are
  created while scrolling once the slots exist. A slot with no row is hidden
  (`display: "none"`). Rows stay in the normal layout flow, so a wrong estimate only moves the
  spacers; rows never overlap.
- **The window moves in steps.** It covers the screen plus `overscan` on each side and stays put
  until the screen comes within a quarter of the overscan of its edge. During a fling, rows rebind
  in a few commits instead of every frame.
- **`scrollToIndex`** goes to the row's estimated offset; for a second after a non-animated call,
  measurements nearby correct it.
- **Sticky rows** are drawn a second time over the list, outside the scroll view, positioned from
  JS. Switching rows and the push-out follow scroll events, a frame behind the UI thread.
- **`maintainVisibleContentPosition`** is done in JS, because native's anchor (the first visible
  view) would show another item once recycled. The list keeps the first visible row's key and
  offset, and when offsets change it scrolls by the difference in the commit that moves the rows.
- **Viewability** is computed from offsets, without measuring views. An item is reported after
  `minimumViewTime` (default 250 ms) of being viewable.

## Demos and tests

- `--es screen list`: 10,000 rows of 1–4 lines, 2,000 more near the end, and Top, Row 5000 and
  End buttons. `--es screen lists`: a SectionList, a grid, a horizontal list, an inverted chat,
  and a feed that keeps its place as posts arrive (`e2e/lists.e2e.ts`).
- `packages/core/test/list.test.tsx`: windowing, recycling (scrolling 400 rows creates no views),
  measurement, `onEndReached`, `scrollToIndex`, and each prop above.
- `pnpm bench:list`: against FlatList (docs/benchmark.md, "Lists against FlatList").

## Not done

- **Scrolling up into rows not measured yet** can shift what's on screen when their heights
  differ from the estimate, unless `maintainVisibleContentPosition` is on. With `itemHeight` it
  can't happen.
- Sticky rows with `inverted`, `horizontal` or `numColumns`; `viewabilityConfigCallbackPairs`;
  `SectionList`'s `SectionSeparatorComponent`.
- The benchmark doesn't cover the layouts and props above.

## iOS

Unbuilt. Nothing here is Android-only: it's JS over `ScrollView` and `View`, and core's
ScrollView already picks iOS's `RCTScrollView` for `horizontal`.
