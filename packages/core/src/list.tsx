import { createEffect, createMemo, createSignal, For, getOwner, onCleanup, Show, untrack, type Accessor } from "solid-js";
import type { NativeScrollEvent, ScrollEvent } from "./events";
import { RefreshControl } from "./refresh-control";
import { afterCommit, devWarn, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import Dimensions from "react-native/Libraries/Utilities/Dimensions";
import type { NativeGesture } from "@vipierozan99/solid-native-gestures";
import { ScrollView, View, type Style } from "./index";
import type { KeyboardShouldPersistTaps } from "./keyboard-taps";

declare const __DEV__: boolean | undefined;
const dev = typeof __DEV__ !== "undefined" && __DEV__;

/** An item in `onViewableItemsChanged`, as FlatList's. */
export interface ViewToken<T> {
  item: T;
  key: unknown;
  index: number;
  isViewable: boolean;
}

/** When an item counts as viewable, as FlatList's `viewabilityConfig`. */
export interface ViewabilityConfig {
  /** Percent of the item that must be on screen. Default 0: any part of it. */
  itemVisiblePercentThreshold?: number;
  /** Percent of the screen the item must cover (or all of the item, if it's smaller). */
  viewAreaCoveragePercentThreshold?: number;
  /** Ms an item must stay viewable before it's reported. Default 250. */
  minimumViewTime?: number;
  /** Nothing is reported before the list is first scrolled. */
  waitForInteraction?: boolean;
}

export interface ListProps<T> {
  /** The items. Only the rows near the visible part of the list are rendered. */
  each: readonly T[];
  /**
   * Renders a row. Rows are recycled: when a row scrolls out, its views are reused for one
   * scrolling in, so `item` and `index` change over a row's life. Read them where they're used
   * (in JSX, memos), not once at the top.
   */
  children: (item: Accessor<T>, index: Accessor<number>) => JSX.Element;
  /** Every row's exact size along the list (height; width if horizontal), dp. Without it rows are measured as they appear. */
  itemHeight?: number;
  /** The size of a row not measured yet, until some are (then their average). Default 48. */
  estimatedItemHeight?: number;
  /** Identifies an item, to remember its measured size when items move. Default: the item. */
  key?: (item: T, index: number) => unknown;
  /**
   * The kind of a row (FlashList's `getItemType`): rows are only recycled into rows of the same
   * kind, so `children` can branch on the kind once, and sizes are estimated per kind. Fixed
   * when the list is made: with it, or without.
   */
  itemType?: (item: T, index: number) => unknown;
  /** How far beyond the visible part to render rows, dp, on each side. Default: one screen. */
  overscan?: number;
  /** Scrolls sideways; rows are laid out in a row. Fixed when the list is made. */
  horizontal?: boolean;
  /** Items side by side in each row (vertical lists). Fixed when the list is made. */
  numColumns?: number;
  /** The style of each row of columns. */
  columnWrapperStyle?: Style;
  /** Flipped: the first item at the bottom (right, if horizontal), where it starts; for chats. Fixed when the list is made. */
  inverted?: boolean;
  /** Before the rows (FlatList's `ListHeaderComponent`). */
  header?: JSX.Element;
  /** After the rows (`ListFooterComponent`). */
  footer?: JSX.Element;
  /** Shown when `each` is empty (`ListEmptyComponent`). */
  empty?: JSX.Element;
  /** Between rows (`ItemSeparatorComponent`); `index` is the row before it. */
  separator?: (index: Accessor<number>) => JSX.Element;
  /**
   * Rows that stick to the top when they scroll past it, until the next one pushes them out
   * (vertical lists, one column, not inverted). Fixed when the list is made: with them, or without.
   */
  stickyHeaderIndices?: readonly number[];
  /**
   * Keeps the first visible row where it is when rows before it are added, removed or measured
   * (from `minIndexForVisible`, default 0). Within `autoscrollToTopThreshold` dp of the start,
   * it goes to the start instead.
   */
  maintainVisibleContentPosition?: boolean | { minIndexForVisible?: number; autoscrollToTopThreshold?: number };
  viewabilityConfig?: ViewabilityConfig;
  /** Items that became viewable or stopped being (`changed`), and all viewable ones. */
  onViewableItemsChanged?: (info: { viewableItems: ViewToken<T>[]; changed: ViewToken<T>[] }) => void;
  /** Called once per length of `each` when the end is within `onEndReachedThreshold` dp. */
  onEndReached?: () => void;
  /** Default 400. */
  onEndReachedThreshold?: number;
  onScroll?: (event: ScrollEvent) => void;
  onScrollBeginDrag?: (event: ScrollEvent) => void;
  onScrollEndDrag?: (event: ScrollEvent) => void;
  onMomentumScrollBegin?: (event: ScrollEvent) => void;
  onMomentumScrollEnd?: (event: ScrollEvent) => void;
  /** `onScroll` on the UI thread (a worklet, with @vipierozan99/solid-native-animated): the payload. */
  onScrollUI?: (event: NativeScrollEvent) => void;
  /** Pull to refresh: a `<RefreshControl refreshing={…} onRefresh={…} />`. */
  refreshControl?: JSX.Element;
  /** FlatList's shorthand for a default `refreshControl`: called on a pull; `refreshing` shows the spinner. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** `false`: the user can't scroll it (it still scrolls from code). */
  scrollEnabled?: boolean;
  /** The scroll view's gesture, for your gestures to relate to (`ScrollView`'s `gesture`). */
  gesture?: NativeGesture;
  /** As `ScrollView`'s. */
  keyboardShouldPersistTaps?: KeyboardShouldPersistTaps;
  /** As `ScrollView`'s. */
  keyboardDismissMode?: "none" | "on-drag" | "interactive";
  showsScrollIndicator?: boolean;
  style?: Style;
  contentContainerStyle?: Style;
  testID?: string;
  /** Gets the handle: a callback, or (`ref={handle}`) a variable, which Solid's compiler assigns. */
  ref?: ListHandle | ((handle: ListHandle) => void);
}

/**
 * RN's `FlatList.scrollToIndex` argument. `viewPosition` places the row in the viewport: 0 at its
 * top (the default), 0.5 in the middle, 1 at its bottom; `viewOffset` moves it that many dp
 * further down (up for a negative one).
 */
export interface ScrollToIndexParams {
  index: number;
  /** Default true, as RN's. */
  animated?: boolean;
  viewOffset?: number;
  viewPosition?: number;
}

/**
 * Each takes its arguments positionally (`scrollToIndex(5, true)`, not animated by default) or
 * as RN's `FlatList` methods take them (`scrollToIndex({ index: 5 })`, animated by default).
 */
export interface ListHandle {
  scrollToIndex(index: number, animated?: boolean): void;
  scrollToIndex(params: ScrollToIndexParams): void;
  scrollToOffset(offset: number, animated?: boolean): void;
  scrollToOffset(params: { offset: number; animated?: boolean }): void;
  scrollToEnd(animated?: boolean): void;
  scrollToEnd(params?: { animated?: boolean }): void;
}

/** A row's views, reused across rows of its type. `i` and `off` mirror the signals for the bookkeeping, which mustn't track them. */
interface Slot {
  i: number;
  off: boolean;
  type: unknown;
  index: Accessor<number>;
  hidden: Accessor<boolean>;
  set(index: number, hidden: boolean): void;
}

interface Layout {
  layout: { width: number; height: number };
}

/**
 * A virtualized, recycling list (docs/list.md). It renders the rows in and near the visible part
 * of a `ScrollView`, between two spacers that stand for the rest. A row that scrolls out of that
 * window is reused for the next one in: it keeps its native views and gets a new `item`, so
 * only the props that read the item change (Solid updates them in place). Rows stay in index
 * order, in the normal layout flow: a wrong size estimate only moves the spacers, it never
 * overlaps rows. With `numColumns`, a row is a line of items.
 */
/** FlatList's (and FlashList's) names for props List has under another name. */
const RN_LIST_PROPS: Record<string, string> = {
  keyExtractor: "key={(item, index) => …}",
  ListHeaderComponent: "header",
  ListFooterComponent: "footer",
  ListEmptyComponent: "empty",
  ItemSeparatorComponent: "separator={(index) => …}",
  getItemType: "itemType",
  getItemLayout: "itemHeight (every row's height)",
  estimatedItemSize: "estimatedItemHeight",
};

/**
 * Warns, in dev, of each prop given under React Native's name (`keyExtractor`) where the
 * component takes it under another (`key`): it would be ignored.
 */
export function checkRNPropNames(component: string, props: Record<string, unknown>, names: Record<string, string>): void {
  if (!dev) return;
  for (const name in names) {
    if (props[name] === undefined) continue;
    devWarn("SN_RN_PROP_NAME", `${component}: \`${name}\` is React Native's name; here it's \`${names[name]}\`. As \`${name}\` it's ignored.`, { key: `${component}.${name}` });
  }
}

/** FlatList's props where List's go: say so, instead of failing on `each.length`. */
function checkListProps(props: Record<string, unknown>): void {
  checkRNPropNames("List", props, RN_LIST_PROPS);
  if (props.each !== undefined && typeof props.children === "function") return;
  const fixes: string[] = [];
  if (props.each === undefined) fixes.push(props.data !== undefined ? "`each`, not `data`, takes the items" : "`each` takes the items, and is missing");
  if (typeof props.children !== "function") {
    fixes.push(props.renderItem !== undefined ? "the row is the child function, not `renderItem`" : "the row is a child function, and is missing");
  }
  throw new Error(`List: ${fixes.join("; ")}. <List each={items()}>{(item, index) => <Row item={item()} />}</List> (docs/list.md).`);
}

export function List<T>(props: ListProps<T>): JSX.Element {
  untrack(() => checkListProps(props as unknown as Record<string, unknown>));
  const horizontal = untrack(() => props.horizontal === true);
  const cols = untrack(() => (horizontal ? 1 : Math.max(1, Math.floor(props.numColumns ?? 1))));
  const inverted = untrack(() => props.inverted === true);
  const typed = untrack(() => props.itemType !== undefined && cols === 1);
  const sticky = untrack(() => (props.stickyHeaderIndices?.length ?? 0) > 0 && !horizontal && !inverted && cols === 1);
  const size = (event: NativeSyntheticEvent) => {
    const { layout } = event.nativeEvent as unknown as Layout;
    return horizontal ? layout.width : layout.height;
  };
  const along = (value: number) => (horizontal ? { width: value } : { height: value });
  const flip = inverted ? { transform: [horizontal ? { scaleX: -1 } : { scaleY: -1 }] } : null;

  const [viewport, setViewport] = createSignal(0);
  // Layout events have no owner: the warning below points here.
  const owner = getOwner();
  /**
   * Dev: a list much bigger than the screen isn't limited in size (it grew to its rows, inside a
   * ScrollView that scrolls the same way, or a parent sized by its content), so every row is in
   * its "visible part": it renders them all and recycles none.
   */
  const checkVirtualized = (length: number) => {
    const window = Dimensions.get("window");
    const screen = horizontal ? window.width : window.height;
    if (length <= screen * 1.5) return;
    devWarn(
      "SN_LIST_NOT_VIRTUALIZED",
      `A list is ${Math.round(length)} dp ${horizontal ? "wide" : "tall"}, more than the screen (${Math.round(screen)}): its size isn't limited, so it renders every row and recycles none. ` +
        `It's usually inside a ScrollView that scrolls the same way, or in a parent sized by its content. Give it a size (flex: 1 in a parent that has one), and put what scrolled with it in its header and footer.`,
      { subject: owner },
    );
  };
  const [scrollPos, setScrollPos] = createSignal(0);
  /** The header's size: where the rows start in the content. */
  const [base, setBase] = createSignal(0);

  // Rows: an item each, or a line of `cols` items.
  const units = () => Math.ceil(props.each.length / cols);
  const keyOfItem = (i: number) => (props.key ? props.key(props.each[i]!, i) : props.each[i]);
  const keyOf = (u: number) => keyOfItem(u * cols);
  const typeOf = (u: number) => (typed ? props.itemType!(props.each[u]!, u) : undefined);

  // Measured sizes by key, their sums per type, and a version bumped when one changes.
  const sizes = new Map<unknown, { size: number; type: unknown }>();
  const stats = new Map<unknown, { sum: number; count: number }>();
  const total = { sum: 0, count: 0 };
  const record = (type: unknown, delta: number, count: number) => {
    total.sum += delta;
    total.count += count;
    if (!typed) return;
    const s = stats.get(type) ?? { sum: 0, count: 0 };
    s.sum += delta;
    s.count += count;
    if (s.count === 0) stats.delete(type);
    else stats.set(type, s);
  };
  const [version, setVersion] = createSignal(0);

  // Sizes of items no longer in `each` go when it changes: they'd skew the estimate, and keep
  // a removed item's key alive.
  let prunedFor: readonly T[] | undefined;
  const prune = (items: readonly T[]) => {
    if (items === prunedFor) return;
    prunedFor = items;
    if (sizes.size === 0) return;
    const live = new Set<unknown>();
    const n = Math.ceil(items.length / cols);
    for (let u = 0; u < n; u++) live.add(keyOf(u));
    for (const [key, entry] of sizes) {
      if (live.has(key)) continue;
      sizes.delete(key);
      record(entry.type, -entry.size, -1);
    }
  };

  /** offsets[u]: the start of row u, from the first row; offsets[n]: all rows' size. */
  const offsets = createMemo(() => {
    version();
    const items = props.each;
    const fixed = props.itemHeight;
    if (fixed === undefined) prune(items);
    const fallback = total.count > 0 ? total.sum / total.count : (props.estimatedItemHeight ?? 48);
    const estimate = (type: unknown) => {
      const s = typed ? stats.get(type) : undefined;
      return s ? s.sum / s.count : fallback;
    };
    const n = Math.ceil(items.length / cols);
    const out = new Float64Array(n + 1);
    for (let u = 0; u < n; u++) {
      out[u + 1] = out[u]! + (fixed ?? sizes.get(keyOf(u))?.size ?? estimate(typeOf(u)));
    }
    return out;
  });

  /** The first row that ends after `y` (rows' coordinates). */
  const rowAt = (y: number) => {
    const o = offsets();
    let lo = 0;
    let hi = o.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (o[mid + 1]! <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  // The rendered rows, as "first:end"; a string, so an unchanged range is equal. The window
  // stays until the visible part comes within a quarter of the overscan of its edge, then
  // moves to the full overscan on both sides: a fling rebinds rows in a few commits, not one a
  // frame.
  let rangeView = 0;
  const range = createMemo<string>((prev) => {
    const n = units();
    const o = offsets();
    // Before the first layout: one guessed screen, no overscan, so the first commit is small.
    const view = viewport() || 800;
    const over = viewport() ? (props.overscan ?? view) : 0;
    // Within the rows: a bounce past either end (iOS), a footer, or an offset past the last row
    // (estimates that measured smaller) still shows the rows at that end.
    const y = Math.min(Math.max(scrollPos() - base(), 0), Math.max(o[n]! - view, 0));
    // A new viewport (the first layout replaces the 800 dp guess) gets a new window.
    if (prev && view === rangeView) {
      const [first, end] = prev.split(":").map(Number) as [number, number];
      const margin = over / 4;
      if (end <= n && o[first]! <= Math.max(0, y - margin) && o[end]! >= Math.min(o[n]!, y + view + margin)) return prev;
    }
    rangeView = view;
    const first = Math.max(0, Math.min(n, rowAt(Math.max(0, y - over))));
    const end = Math.min(n, rowAt(y + view + over) + 1);
    return `${first}:${Math.max(first, end)}`;
  });
  const bounds = () => range().split(":").map(Number) as [number, number];

  // Slots in index order, then the unused ones (hidden). A slot whose row is still in range
  // keeps it; the others take the rows that came into range, of their type.
  let pool: Slot[] = [];
  const slots = createMemo(() => {
    const [first, end] = bounds();
    const kept = new Map<number, Slot>();
    const free = new Map<unknown, Slot[]>();
    for (const slot of pool) {
      if (!slot.off && slot.i >= first && slot.i < end && !kept.has(slot.i) && slot.type === typeOf(slot.i)) kept.set(slot.i, slot);
      else {
        const list = free.get(slot.type);
        if (list) list.push(slot);
        else free.set(slot.type, [slot]);
      }
    }
    // Reuse the farthest first: they're the ones that scrolled away.
    for (const list of free.values()) list.sort((a, b) => Math.abs(a.i - first) - Math.abs(b.i - first));
    const shown: Slot[] = [];
    for (let i = first; i < end; i++) {
      let slot = kept.get(i);
      if (!slot) {
        const type = typeOf(i);
        slot = free.get(type)?.pop() ?? newSlot(type);
        slot.set(i, false);
      }
      shown.push(slot);
    }
    const rest: Slot[] = [];
    for (const list of free.values()) {
      for (const slot of list) {
        slot.set(slot.i, true);
        rest.push(slot);
      }
    }
    pool = shown.concat(rest);
    return pool;
  });

  const measure = (slot: Slot, event: NativeSyntheticEvent) => {
    if (props.itemHeight !== undefined || slot.off || slot.i >= units()) return;
    const value = size(event);
    const key = keyOf(slot.i);
    const previous = sizes.get(key);
    if (previous?.size === value) return;
    if (previous) record(previous.type, value - previous.size, 0);
    else record(slot.type, value, 1);
    sizes.set(key, { size: value, type: slot.type });
    setVersion(version() + 1);
    if (target && performance.now() < target.until && !target.queued) {
      // Rows measured on the way there move the target: go to where it is now, once this
      // event's writes have settled (offsets() reads the old value until then).
      const t = target;
      t.queued = true;
      queueMicrotask(() => {
        t.queued = false;
        const offset = t.at();
        if (t !== target || offset === t.offset) return;
        t.offset = offset;
        scrollTo(offset, false);
      });
    }
  };

  let scroller: { dispatchCommand(name: string, args: unknown[]): void } | undefined;
  const scrollTo = (offset: number, animated: boolean) =>
    scroller?.dispatchCommand("scrollTo", horizontal ? [offset, 0, animated] : [0, offset, animated]);

  // maintainVisibleContentPosition: the first visible row (from minIndexForVisible) and how far
  // it starts from the screen's start, kept on each scroll; when the rows change, the list
  // scrolls so that row is as far from the start again.
  const anchoring = () => {
    const m = props.maintainVisibleContentPosition;
    return m === true ? {} : m || null;
  };
  let anchor: { key: unknown; delta: number } | null = null;
  /** `pos`: the scroll position, which a signal read right after it's set wouldn't give yet. */
  const setAnchor = (pos = untrack(scrollPos)) => {
    const m = untrack(anchoring);
    const n = untrack(units);
    if (!m || n === 0) return void (anchor = null);
    const y = pos - untrack(base);
    const minUnit = Math.floor((m.minIndexForVisible ?? 0) / cols);
    const u = Math.min(n - 1, Math.max(untrack(() => rowAt(Math.max(0, y))), minUnit));
    anchor = { key: untrack(() => keyOf(u)), delta: untrack(offsets)[u]! - y };
  };
  createEffect(
    () => offsets(),
    (o) => {
      const m = untrack(anchoring);
      if (!m || !anchor) return setAnchor();
      const { key, delta } = anchor;
      const n = o.length - 1;
      // The items as they are now (`offsets` is what this runs for).
      const u = untrack(() => {
        for (let i = 0; i < n; i++) if (keyOf(i) === key) return i;
        return -1;
      });
      if (u < 0) return setAnchor();
      const now = untrack(scrollPos);
      const threshold = m.autoscrollToTopThreshold;
      const pos = threshold !== undefined && now - untrack(base) <= threshold ? 0 : untrack(base) + o[u]! - delta;
      if (Math.abs(pos - now) < 0.5) return;
      setScrollPos(pos);
      // After the commit that moves the rows, so native scrolls in the frame they move.
      afterCommit(() => scrollTo(pos, false));
      if (pos === 0) setAnchor(0);
    },
  );

  let endReachedAt = -1;
  let interacted = false;
  const onScroll = (event: NativeSyntheticEvent) => {
    const offset = (event.nativeEvent as unknown as { contentOffset: { x: number; y: number } }).contentOffset;
    const pos = horizontal ? offset.x : offset.y;
    setScrollPos(pos);
    interacted = true;
    setAnchor(pos);
    const n = props.each.length;
    const end = base() + offsets()[units()]!;
    if (props.onEndReached && endReachedAt !== n && pos + viewport() >= end - (props.onEndReachedThreshold ?? 400)) {
      endReachedAt = n;
      props.onEndReached();
    }
    props.onScroll?.(event as ScrollEvent);
  };

  // A row scrolled to without animation, for a second: its offset is estimated until the rows
  // around it are measured, so measure() follows it.
  let target: { unit: number; at: () => number; offset: number; until: number; queued?: boolean } | undefined;
  /** Where to scroll for row `unit` at `viewPosition` of the viewport, moved by `viewOffset`. */
  const offsetOf = (unit: number, viewOffset: number, viewPosition: number): number => {
    const o = offsets();
    const top = base() + (o[unit] ?? 0);
    if (!viewOffset && !viewPosition) return top;
    const row = (o[unit + 1] ?? o[unit] ?? 0) - (o[unit] ?? 0);
    return Math.max(0, top - viewPosition * (viewport() - row) - viewOffset);
  };
  // Read once, untracked: `ref={handle}` is a getter the compiler made.
  const ref = untrack(() => props.ref);
  if (typeof ref === "function") ref({
    scrollToOffset: (arg: number | { offset: number; animated?: boolean }, positional: boolean = false) => {
      const { offset, animated = true }: { offset: number; animated?: boolean } = typeof arg === "number" ? { offset: arg, animated: positional } : arg;
      target = undefined;
      scrollTo(offset, animated);
    },
    scrollToIndex: (arg: number | ScrollToIndexParams, positional: boolean = false) => {
      const { index, animated = true, viewOffset = 0, viewPosition = 0 }: ScrollToIndexParams = typeof arg === "number" ? { index: arg, animated: positional } : arg;
      const unit = Math.floor(index / cols);
      const at = () => offsetOf(unit, viewOffset, viewPosition);
      const offset = at();
      target = animated ? undefined : { unit, at, offset, until: performance.now() + 1000 };
      scrollTo(offset, animated);
    },
    scrollToEnd: (arg?: boolean | { animated?: boolean }) => {
      const animated = typeof arg === "object" ? (arg.animated ?? true) : (arg ?? false);
      target = undefined;
      scroller?.dispatchCommand("scrollToEnd", [animated]);
    },
  } as ListHandle);

  createViewability(props, {
    cols,
    keyOfItem,
    offsets,
    base,
    scrollPos,
    viewport,
    interacted: () => interacted,
  });

  /** An item's accessor for a row's `index`; the last item while the index is past the end. */
  const itemAt = (index: Accessor<number>) =>
    createMemo<T>((last) => {
      const item = props.each[index()];
      return item === undefined ? ((last ?? props.each[0]) as T) : item;
    });

  /** A row's contents: its item, or its line of items. */
  const unit = (index: Accessor<number>): JSX.Element => {
    if (cols === 1) return props.children(itemAt(index), index);
    return (
      <View style={[{ flexDirection: "row" }, props.columnWrapperStyle]}>
        {Array.from({ length: cols }, (_, c) => {
          const i = () => index() * cols + c;
          const absent = () => i() >= props.each.length;
          return (
            <View style={{ flex: 1, opacity: absent() ? 0 : 1 }} pointerEvents={absent() ? "none" : "auto"}>
              {props.children(itemAt(i), i)}
            </View>
          );
        })}
      </View>
    );
  };

  const separated = (index: Accessor<number>) => {
    const separator = props.separator;
    if (!separator) return null;
    return <Show when={index() < units() - 1}>{separator(index)}</Show>;
  };

  const list = (
    <ScrollView
      testID={props.testID}
      gesture={props.gesture}
      horizontal={horizontal}
      keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
      keyboardDismissMode={props.keyboardDismissMode}
      showsVerticalScrollIndicator={horizontal ? undefined : props.showsScrollIndicator}
      showsHorizontalScrollIndicator={horizontal ? props.showsScrollIndicator : undefined}
      style={sticky ? { flex: 1 } : flip ? [props.style, flip] : props.style}
      contentContainerStyle={props.contentContainerStyle}
      ref={(node: { dispatchCommand(name: string, args: unknown[]): void }) => (scroller = node)}
      onLayout={(event: NativeSyntheticEvent) => {
        setViewport(size(event));
        if (dev) checkVirtualized(size(event));
      }}
      onScroll={onScroll}
      onScrollBeginDrag={props.onScrollBeginDrag}
      onScrollEndDrag={props.onScrollEndDrag}
      onMomentumScrollBegin={props.onMomentumScrollBegin}
      onMomentumScrollEnd={props.onMomentumScrollEnd}
      onScrollUI={props.onScrollUI}
      scrollEnabled={props.scrollEnabled}
      refreshControl={
        props.refreshControl ??
        (props.onRefresh ? <RefreshControl refreshing={props.refreshing ?? false} onRefresh={props.onRefresh} /> : undefined)
      }
    >
      <Show when={props.header}>
        {(() => {
          onCleanup(() => setBase(0));
          return (
            <View style={flip} onLayout={(event: NativeSyntheticEvent) => setBase(size(event))}>
              {props.header}
            </View>
          );
        })()}
      </Show>
      <Show when={props.each.length === 0 && props.empty}>
        <View style={flip}>{props.empty}</View>
      </Show>
      <View style={along(offsets()[bounds()[0]]!)} />
      <For each={slots()}>
        {(slot) => (
          <View style={[flip, { display: slot.hidden() ? "none" : "flex" }]} onLayout={(event: NativeSyntheticEvent) => measure(slot, event)}>
            {unit(slot.index)}
            {separated(slot.index)}
          </View>
        )}
      </For>
      <View
        style={along(
          (() => {
            const o = offsets();
            return o[o.length - 1]! - o[bounds()[1]]!;
          })(),
        )}
      />
      <Show when={props.footer}>
        <View style={flip}>{props.footer}</View>
      </Show>
    </ScrollView>
  );
  if (!sticky) return list;

  // Sticky rows: the current one is drawn again over the list, outside the scroll view, so it
  // stays put while the list scrolls; the next one pushes it out as it reaches it.
  const stuck = createMemo(() => {
    const indices = [...(props.stickyHeaderIndices ?? [])].sort((a, b) => a - b);
    const o = offsets();
    const y = scrollPos() - base();
    let current = -1;
    let next = -1;
    for (const s of indices) {
      if (s >= units()) break;
      if (o[s]! <= y) current = s;
      else {
        next = s;
        break;
      }
    }
    return { current, next };
  });
  const [stuckSize, setStuckSize] = createSignal(0);
  const [stuckIndex, setStuckIndex] = createSignal(0, { ownedWrite: true });
  createEffect(
    () => stuck().current,
    (current) => {
      if (current >= 0) setStuckIndex(current);
    },
  );
  const stuckType = createMemo(() => (typed && stuck().current >= 0 ? typeOf(stuck().current) : undefined));
  const stuckRow = createMemo(() => {
    stuckType();
    return untrack(() => props.children(itemAt(stuckIndex), stuckIndex));
  });
  const shift = () => {
    const { next } = stuck();
    if (next < 0) return 0;
    return Math.min(0, base() + offsets()[next]! - scrollPos() - stuckSize());
  };
  return (
    <View style={[{ overflow: "hidden" }, props.style]}>
      {list}
      <View
        pointerEvents="box-none"
        onLayout={(event: NativeSyntheticEvent) => setStuckSize(size(event))}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          display: stuck().current < 0 ? "none" : "flex",
          transform: [{ translateY: shift() }],
        }}
      >
        {stuckRow()}
      </View>
    </View>
  );
}

/** FlatList's `onViewableItemsChanged`, from the list's offsets and scroll position. */
function createViewability<T>(
  props: ListProps<T>,
  list: {
    cols: number;
    keyOfItem: (i: number) => unknown;
    offsets: Accessor<Float64Array>;
    base: Accessor<number>;
    scrollPos: Accessor<number>;
    viewport: Accessor<number>;
    interacted: () => boolean;
  },
): void {
  if (!untrack(() => props.onViewableItemsChanged)) return;
  /** Viewable items by key, and since when. */
  const since = new Map<unknown, { index: number; at: number }>();
  let reported = new Map<unknown, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));

  const viewable = (): Map<unknown, number> => {
    const out = new Map<unknown, number>();
    const config = props.viewabilityConfig ?? {};
    const view = list.viewport();
    if (view === 0 || (config.waitForInteraction && !list.interacted())) return out;
    const o = list.offsets();
    const start = list.scrollPos() - list.base();
    const end = start + view;
    const n = o.length - 1;
    // The first row that ends after the start; on to the first that starts past the end.
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (o[mid + 1]! <= start) lo = mid + 1;
      else hi = mid;
    }
    for (let u = lo; u < n && o[u]! < end; u++) {
      const top = o[u]!;
      const size = o[u + 1]! - top;
      const visible = Math.max(0, Math.min(end, top + size) - Math.max(start, top));
      let ok: boolean;
      if (config.viewAreaCoveragePercentThreshold !== undefined) {
        ok = visible === size || (100 * visible) / view >= config.viewAreaCoveragePercentThreshold;
      } else {
        const threshold = config.itemVisiblePercentThreshold ?? 0;
        ok = threshold === 0 ? visible > 0 : size > 0 && (100 * visible) / size >= threshold;
      }
      if (!ok) continue;
      for (let c = 0; c < list.cols; c++) {
        const i = u * list.cols + c;
        if (i < props.each.length) out.set(list.keyOfItem(i), i);
      }
    }
    return out;
  };

  const check = () => {
    clearTimeout(timer);
    timer = undefined;
    const now = performance.now();
    const minimum = props.viewabilityConfig?.minimumViewTime ?? 250;
    const current = untrack(viewable);
    for (const key of since.keys()) if (!current.has(key)) since.delete(key);
    for (const [key, index] of current) {
      const entry = since.get(key);
      if (entry) entry.index = index;
      else since.set(key, { index, at: now });
    }
    const next = new Map<unknown, number>();
    let wait = Infinity;
    for (const [key, { index, at }] of since) {
      if (now - at >= minimum) next.set(key, index);
      else wait = Math.min(wait, at + minimum - now);
    }
    const token = (key: unknown, index: number, isViewable: boolean): ViewToken<T> => ({
      item: props.each[index]!,
      key,
      index,
      isViewable,
    });
    const changed: ViewToken<T>[] = [];
    for (const [key, index] of next) if (!reported.has(key)) changed.push(token(key, index, true));
    for (const [key, index] of reported) if (!next.has(key)) changed.push(token(key, current.get(key) ?? index, false));
    reported = next;
    if (wait < Infinity) timer = setTimeout(check, wait);
    if (changed.length === 0) return;
    const viewableItems = [...next].map(([key, index]) => token(key, index, true)).sort((a, b) => a.index - b.index);
    props.onViewableItemsChanged?.({ viewableItems, changed });
  };

  createEffect(
    () => [list.offsets(), list.scrollPos(), list.viewport(), list.base(), props.each],
    () => check(),
  );
}

function newSlot(type: unknown): Slot {
  const [index, setIndex] = createSignal(0, { ownedWrite: true });
  const [hidden, setHidden] = createSignal(false, { ownedWrite: true });
  const slot: Slot = {
    i: 0,
    off: false,
    type,
    index,
    hidden,
    set(i, off) {
      if (slot.i !== i) setIndex((slot.i = i));
      if (slot.off !== off) setHidden((slot.off = off));
    },
  };
  return slot;
}
