import { createMemo, createSignal, For, type Accessor } from "solid-js";
import type { JSX, NativeSyntheticEvent } from "@solid-native/renderer";
import type { NativeGesture } from "@solid-native/gestures";
import { ScrollView, View, type Style } from "./index";
import type { KeyboardShouldPersistTaps } from "./keyboard-taps";

export interface ListProps<T> {
  /** The items. Only the rows near the visible part of the list are rendered. */
  each: readonly T[];
  /**
   * Renders a row. Rows are recycled: when a row scrolls out, its views are reused for one
   * scrolling in, so `item` and `index` change over a row's life. Read them where they're used
   * (in JSX, memos), not once at the top.
   */
  children: (item: Accessor<T>, index: Accessor<number>) => JSX.Element;
  /** Every row's exact height, dp. Without it rows are measured as they appear. */
  itemHeight?: number;
  /** The height of a row not measured yet, until some are (then their average). Default 48. */
  estimatedItemHeight?: number;
  /** Identifies an item, to remember its measured height when items move. Default: the item. */
  key?: (item: T, index: number) => unknown;
  /** How far beyond the visible part to render rows, dp, on each side. Default: one screen. */
  overscan?: number;
  /** Called once per length of `each` when the end is within `onEndReachedThreshold` dp. */
  onEndReached?: () => void;
  /** Default 400. */
  onEndReachedThreshold?: number;
  onScroll?: (event: NativeSyntheticEvent) => void;
  /** The scroll view's gesture, for your gestures to relate to (`ScrollView`'s `gesture`). */
  gesture?: NativeGesture;
  /** As `ScrollView`'s. */
  keyboardShouldPersistTaps?: KeyboardShouldPersistTaps;
  /** As `ScrollView`'s. */
  keyboardDismissMode?: "none" | "on-drag" | "interactive";
  style?: Style;
  contentContainerStyle?: Style;
  testID?: string;
  ref?: (handle: ListHandle) => void;
}

export interface ListHandle {
  scrollToIndex(index: number, animated?: boolean): void;
  scrollToOffset(offset: number, animated?: boolean): void;
}

/** A row's views, reused across rows. `i` and `off` mirror the signals for the bookkeeping, which mustn't track them. */
interface Slot {
  i: number;
  off: boolean;
  index: Accessor<number>;
  hidden: Accessor<boolean>;
  set(index: number, hidden: boolean): void;
}

/**
 * A virtualized, recycling list (M5). It renders the rows in and near the visible part of a
 * `ScrollView`, between two spacers that stand for the rest. A row that scrolls out of that
 * window is reused for the next one in: it keeps its native views and gets a new `item`, so
 * only the props that read the item change (Solid updates them in place). Rows stay in index
 * order, in the normal layout flow: a wrong height estimate only moves the spacers, it never
 * overlaps rows.
 */
export function List<T>(props: ListProps<T>): JSX.Element {
  const [viewport, setViewport] = createSignal(0);
  const [scrollY, setScrollY] = createSignal(0);
  // Measured heights by key, and a version bumped when one changes.
  const heights = new Map<unknown, number>();
  let measuredSum = 0;
  const [version, setVersion] = createSignal(0);
  const keyOf = (i: number) => (props.key ? props.key(props.each[i]!, i) : props.each[i]);

  // Heights of items no longer in `each` go when it changes: they'd skew the estimate, and keep
  // a removed item's key alive.
  let prunedFor: readonly T[] | undefined;
  const prune = (items: readonly T[]) => {
    if (items === prunedFor) return;
    prunedFor = items;
    if (heights.size === 0) return;
    const live = new Set<unknown>();
    for (let i = 0; i < items.length; i++) live.add(keyOf(i));
    for (const [key, height] of heights) {
      if (live.has(key)) continue;
      heights.delete(key);
      measuredSum -= height;
    }
  };

  /** offsets[i]: the top of row i; offsets[n]: the content's height. */
  const offsets = createMemo(() => {
    version();
    const items = props.each;
    const fixed = props.itemHeight;
    if (fixed === undefined) prune(items);
    const estimate = fixed ?? (heights.size > 0 ? measuredSum / heights.size : (props.estimatedItemHeight ?? 48));
    const out = new Float64Array(items.length + 1);
    for (let i = 0; i < items.length; i++) {
      out[i + 1] = out[i]! + (fixed ?? heights.get(keyOf(i)) ?? estimate);
    }
    return out;
  });

  /** The first row at or after `y`. */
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
    const n = props.each.length;
    const o = offsets();
    // Before the first layout: one guessed screen, no overscan, so the first commit is small.
    const view = viewport() || 800;
    const over = viewport() ? (props.overscan ?? view) : 0;
    const y = scrollY();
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

  // Slots in index order, then the unused ones (hidden). A slot whose row is still in range
  // keeps it; the others take the rows that came into range.
  let pool: Slot[] = [];
  const slots = createMemo(() => {
    const [first, end] = range().split(":").map(Number) as [number, number];
    const kept = new Map<number, Slot>();
    const free: Slot[] = [];
    for (const slot of pool) {
      if (!slot.off && slot.i >= first && slot.i < end && !kept.has(slot.i)) kept.set(slot.i, slot);
      else free.push(slot);
    }
    // Reuse the farthest first: they're the ones that scrolled away.
    free.sort((a, b) => Math.abs(a.i - first) - Math.abs(b.i - first));
    const shown: Slot[] = [];
    for (let i = first; i < end; i++) {
      let slot = kept.get(i);
      if (!slot) {
        slot = free.pop() ?? newSlot();
        slot.set(i, false);
      }
      shown.push(slot);
    }
    for (const slot of free) slot.set(slot.i, true);
    pool = shown.concat(free);
    return pool;
  });

  const measure = (slot: Slot, event: NativeSyntheticEvent) => {
    if (props.itemHeight !== undefined || slot.off) return;
    const height = (event.nativeEvent as unknown as { layout: { height: number } }).layout.height;
    const key = keyOf(slot.i);
    const previous = heights.get(key);
    if (previous === height) return;
    measuredSum += height - (previous ?? 0);
    heights.set(key, height);
    setVersion(version() + 1);
    if (target && performance.now() < target.until && !target.queued) {
      // Rows measured on the way there move the target: go to where it is now, once this
      // event's writes have settled (offsets() reads the old value until then).
      const t = target;
      t.queued = true;
      queueMicrotask(() => {
        t.queued = false;
        const offset = offsets()[t.index] ?? 0;
        if (t !== target || offset === t.offset) return;
        t.offset = offset;
        scroller?.dispatchCommand("scrollTo", [0, offset, false]);
      });
    }
  };

  let endReachedAt = -1;
  const onScroll = (event: NativeSyntheticEvent) => {
    const y = (event.nativeEvent as unknown as { contentOffset: { y: number } }).contentOffset.y;
    setScrollY(y);
    const n = props.each.length;
    const total = offsets()[n]!;
    if (props.onEndReached && endReachedAt !== n && y + viewport() >= total - (props.onEndReachedThreshold ?? 400)) {
      endReachedAt = n;
      props.onEndReached();
    }
    props.onScroll?.(event);
  };

  let scroller: { dispatchCommand(name: string, args: unknown[]): void } | undefined;
  // A row scrolled to without animation, for a second: its offset is estimated until the rows
  // around it are measured, so measure() follows it.
  let target: { index: number; offset: number; until: number; queued?: boolean } | undefined;
  props.ref?.({
    scrollToOffset: (offset, animated = false) => {
      target = undefined;
      scroller?.dispatchCommand("scrollTo", [0, offset, animated]);
    },
    scrollToIndex: (index, animated = false) => {
      const offset = offsets()[index] ?? 0;
      target = animated ? undefined : { index, offset, until: performance.now() + 1000 };
      scroller?.dispatchCommand("scrollTo", [0, offset, animated]);
    },
  });

  return (
    <ScrollView
      testID={props.testID}
      gesture={props.gesture}
      keyboardShouldPersistTaps={props.keyboardShouldPersistTaps}
      keyboardDismissMode={props.keyboardDismissMode}
      style={props.style}
      contentContainerStyle={props.contentContainerStyle}
      ref={(node: { dispatchCommand(name: string, args: unknown[]): void }) => (scroller = node)}
      onLayout={(event: NativeSyntheticEvent) => setViewport((event.nativeEvent as unknown as { layout: { height: number } }).layout.height)}
      onScroll={onScroll}
    >
      <View style={{ height: offsets()[Number(range().split(":")[0])]! }} />
      <For each={slots()}>
        {(slot) => (
          <View style={{ display: slot.hidden() ? "none" : "flex" }} onLayout={(event: NativeSyntheticEvent) => measure(slot, event)}>
            {props.children(
              createMemo<T>((last) => {
                const item = props.each[slot.index()];
                return item === undefined ? (last as T) : item;
              }),
              slot.index,
            )}
          </View>
        )}
      </For>
      <View style={{ height: (() => {
        const o = offsets();
        return o[o.length - 1]! - o[Number(range().split(":")[1])]!;
      })() }} />
    </ScrollView>
  );
}

function newSlot(): Slot {
  const [index, setIndex] = createSignal(0, { ownedWrite: true });
  const [hidden, setHidden] = createSignal(false, { ownedWrite: true });
  const slot: Slot = {
    i: 0,
    off: false,
    index,
    hidden,
    set(i, off) {
      if (slot.i !== i) setIndex((slot.i = i));
      if (slot.off !== off) setHidden((slot.off = off));
    },
  };
  return slot;
}
