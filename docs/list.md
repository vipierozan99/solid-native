# List: a recycling list

M5 (docs/architecture.md §13). `List` is in `@solid-native/core` (`src/list.tsx`). It's plain Solid on
top of `ScrollView` and `View`, with no native code, so it isn't tied to a platform. It has
been checked on the Android emulator; iOS isn't built.

## API

```tsx
import { List, type ListHandle } from "@solid-native/core";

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
  top of the row.
- `itemHeight`: every row's exact height. Without it, rows are measured as they appear
  (`onLayout`). Rows not measured yet count as the average of the measured ones, or as
  `estimatedItemHeight` (default 48) before any are measured.
- `key`: what identifies an item's measured height when items move. Defaults to the item
  itself.
- `overscan`: how far beyond the screen to render, dp, on each side. Defaults to one screen.
- `onEndReached` is called once per length of `each`, when the end comes within
  `onEndReachedThreshold` dp (default 400).
- `ListHandle`: `scrollToIndex(index, animated?)` and `scrollToOffset(offset, animated?)`.
  The ScrollView's `scrollTo` command does the scrolling.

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

## Demos and tests

- `--es screen list` (playground: "Recycling list"): 10,000 rows of 1–4 lines; 2,000 more
  load when the end comes near; Top, Row 5000 and End (animated) buttons.
- `packages/core/test/list.test.tsx`: the window and spacers, hysteresis, recycling (scrolling
  through 400 rows creates no views), measurement and estimates, `onEndReached` per length,
  changes to `each`, `scrollToIndex` with its correction.
- `--es screen listbench --es scenario <n>` and `pnpm bench:list`: the benchmark against
  FlatList (docs/benchmark.md, "Lists against FlatList").

## Not done

- **Scrolling up into rows not measured yet** can shift what's on screen when their real
  heights differ from the estimate: the top spacer changes height. `maintainVisibleContentPosition`
  or an offset correction on measure would anchor the first visible row. With `itemHeight`
  this can't happen.
- Horizontal lists, sticky headers, separators, multiple columns, and row types (pools per
  kind of row) aren't built.
- Recomputing offsets is O(n) per batch of measurements: about 10,000 map reads. A Fenwick
  tree would make it O(log n) if long lists show it.
