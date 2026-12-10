# List: a recycling list

M5 (docs/architecture.md §13). `List` and `SectionList` are in `@vipierozan99/solid-native-core` (`src/list.tsx`, `src/section-list.tsx`). It's plain Solid on
top of `ScrollView` and `View`, with no native code, so it isn't tied to a platform. It has
been checked on the Android emulator; iOS isn't built.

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

- `children(item, index)` renders a row. Both are accessors, and they **change over the row's
  life**: rows are recycled. Read them where they're used (in JSX, in memos), not once at the
  top of the row. Solid 2's `<For>` is the other way round: its item is a plain value (only the
  index is an accessor), because a `For` row lives with its item. A `List` slot shows one item,
  then another as you scroll, so the item has to be read through `item()`.
- `itemHeight`: every row's exact height. Without it, rows are measured as they appear
  (`onLayout`). Rows not measured yet count as the average of the measured ones, or as
  `estimatedItemHeight` (default 48) before any are measured.
- `key`: what identifies an item's measured height when items move. Defaults to the item
  itself.
- `overscan`: how far beyond the screen to render, dp, on each side. Defaults to one screen.
- `onEndReached` is called once per length of `each`, when the end comes within
  `onEndReachedThreshold` dp (default 400).
- `ListHandle`: `scrollToIndex(index, animated?)`, `scrollToOffset(offset, animated?)` and
  `scrollToEnd(animated?)`, not animated by default; or as RN's `FlatList` takes them, animated by
  default: `scrollToIndex({ index, animated, viewPosition, viewOffset })` (`viewPosition` 0.5
  centers the row, 1 puts it at the bottom; `viewOffset` moves it down that many dp),
  `scrollToOffset({ offset, animated })`, `scrollToEnd({ animated })`. The ScrollView's `scrollTo` and `scrollToEnd` commands do the scrolling.

FlatList's other props, under Solid names where they take JSX:

| FlatList | List |
| --- | --- |
| `horizontal` | `horizontal`: the list scrolls sideways, sizes are widths (`itemHeight` is then the width) |
| `numColumns`, `columnWrapperStyle` | The same. A row is a line of items; an incomplete last line has transparent cells |
| `inverted` | The same: the list and each row are flipped (`scaleY: -1`), as FlatList does |
| `ListHeaderComponent`, `ListFooterComponent`, `ListEmptyComponent` | `header`, `footer`, `empty` (JSX) |
| `ItemSeparatorComponent` | `separator={(index) => …}`, rendered inside the row before it |
| `stickyHeaderIndices` | The same (vertical, one column, not inverted) |
| `maintainVisibleContentPosition` | The same, or `true` for `{ minIndexForVisible: 0 }` |
| `viewabilityConfig`, `onViewableItemsChanged` | The same; tokens are `{ item, key, index, isViewable }` |
| FlashList's `getItemType` | `itemType` |
| `refreshControl`, or `onRefresh` and `refreshing` | The same: `onRefresh` makes a default `RefreshControl` |
| `onScrollBeginDrag`, `onScrollEndDrag`, `onMomentumScrollBegin`, `onMomentumScrollEnd`, `scrollEnabled` | The same, on its ScrollView (a momentum handler turns on Android's `sendMomentumEvents`, as RN's does) |
| Reanimated's scroll handler | `onScrollUI`, a worklet on the UI thread (`event.contentOffset`) |
| `SectionList` | `SectionList` (below) |

`horizontal`, `numColumns`, `inverted`, `itemType` and whether there are sticky rows are read
once, when the list is made.

### SectionList

```tsx
<SectionList
  sections={[{ key: "a", title: "A", data: ["a1", "a2"] }, …]}
  sectionHeader={(section) => <Text>{section().title}</Text>}
  sectionFooter={(section) => …}
  separator={(index, section) => <Divider />}
  stickySectionHeaders
  ref={(h) => h.scrollToLocation({ sectionIndex: 1, itemIndex: 0 })}
>
  {(item, index, section) => <Row item={item()} />}
</SectionList>
```

It's a `List` of the sections flattened into rows of three kinds (header, item, footer), with
`itemType` set to the kind. `stickySectionHeaders` defaults to false, as RN's on Android. The
separator goes between items of a section only. `onViewableItemsChanged` reports items, not
headers or footers.

### Row types

With `itemType`, a row is only recycled into rows of its own kind, and sizes are estimated per
kind. `children` is then called once per row with an item of that kind: it can read the kind
once, untracked (`untrack(item)`), and build that kind's views. That's what SectionList does.

## Give it a size

The list renders the rows within its own size, so it needs one: `flex: 1` in a parent that has
a size, or a fixed height. Inside a `ScrollView` that scrolls the same way it has none: it grows
to hold every row, and renders them all. Put what should scroll with the list in its `header`
and `footer` instead. Dev warns when a list is laid out at more than one and a half screens
(`SN_LIST_NOT_VIRTUALIZED`, docs/diagnostics.md).

## How it works

The list is a `ScrollView` whose content is a top spacer, the rendered rows, and a bottom
spacer. The spacers' heights stand for the rows that aren't rendered. Offsets are a prefix sum
over measured or estimated heights, kept in a `Float64Array`. A binary search finds the rows
for a scroll position.

**Slots.** A row's views belong to a slot, and slots are reused. When the window moves, a slot
whose row is still in it keeps that row. The others, farthest first, take the rows coming in:
the slot's `index` signal changes, so only the props that read the item update, in place,
through Solid. No views are created while scrolling once the slots exist. A slot with no row
is hidden (`display: "none"`), not removed. Rows stay in index order in the normal layout
flow. A wrong estimate only moves the spacers; rows never overlap.

**The window moves in steps.** It covers the screen plus `overscan` on each side, and it stays
put until the screen comes within a quarter of the overscan of its edge. Then it jumps to the
full overscan again. During a fling, rows rebind in a few commits instead of one per frame.

**scrollToIndex** goes to the row's estimated offset. For a second after a non-animated call,
measurements of the rows near it can move it, and the list scrolls again to where the row is
now. With varying heights, the jump to row 5,000 in the demo lands exactly on it.

**Sticky rows** are drawn a second time over the list, outside the scroll view: the current
sticky row (the last one that has scrolled past the top), positioned with JS. Since it's outside
the scroll view, it doesn't move while the list scrolls; only switching to the next row and the
push-out (the next sticky row reaching it) follow the scroll events, a frame behind the UI
thread. RN draws them inside the scroll view, moved by a native-driver animation.

**maintainVisibleContentPosition** is done in JS, not by native's: the rows' views are
recycled, so native's anchor (the first visible view) would show another item after a change.
On each scroll the list keeps the first visible row's key and its distance from the top. When
the offsets change (rows added or removed before it, or measured), it scrolls by the
difference, in the commit that moves the rows (`afterCommit`), so the screen doesn't jump.

**Viewability** is computed from the offsets and the scroll position, without measuring views.
An item is reported once it has been viewable for `minimumViewTime` (default 250 ms); one that
stops being is reported then too.

## Demos and tests

- `--es screen list` (playground: "Recycling list"): 10,000 rows of 1–4 lines; 2,000 more
  load when the end comes near; Top, Row 5000 and End (animated) buttons.
- `--es screen lists` (playground: "List layouts"): SectionList with sticky headers and
  separators, a 3-column grid, a horizontal list, an inverted chat, and a feed that keeps its
  place when posts come in above, with the viewable posts shown. `e2e/lists.e2e.ts`.
- `packages/core/test/list.test.tsx`: the window and spacers, hysteresis, recycling (scrolling
  through 400 rows creates no views), measurement and estimates, `onEndReached` per length,
  changes to `each`, `scrollToIndex` with its correction; and each of the props above.
- `--es screen listbench --es scenario <n>` and `pnpm bench:list`: the benchmark against
  FlatList (docs/benchmark.md, "Lists against FlatList").

## Not done

- **Scrolling up into rows not measured yet** can shift what's on screen when their real
  heights differ from the estimate, unless `maintainVisibleContentPosition` is on (it anchors
  the first visible row). With `itemHeight` this can't happen.
- Sticky rows with `inverted`, `horizontal` or `numColumns`; `viewabilityConfigCallbackPairs`; `SectionList`'s `SectionSeparatorComponent`.
- The benchmark hasn't been run again since these were added. They cost nothing when unused
  (viewability and anchoring do no work without their props), but the rows' wrapper is now
  shared by all of them.

## iOS

Unbuilt, as the rest of iOS (CLAUDE.md). Nothing here is Android-only: it's JS over
`ScrollView` and `View`. `horizontal` uses RN's `RCTScrollView` with `horizontal` on iOS, where
Android has a separate `AndroidHorizontalScrollView`; core's ScrollView already picks it.
