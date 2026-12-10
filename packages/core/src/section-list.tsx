import { createMemo, omit, Show, untrack, type Accessor } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";
import { checkRNPropNames, List, type ListHandle, type ListProps, type ViewToken } from "./list";

/** A section: its items in `data`, and whatever else its header and footer read. */
export interface Section<T> {
  data: readonly T[];
  /** Identifies the section. Default: its index. */
  key?: string;
}

/** A row of a section list: a section's header, one of its items, or its footer. */
type Entry<T, S> =
  | { kind: "header"; section: S; key: unknown }
  | { kind: "item"; section: S; item: T; index: number; key: unknown; last: boolean }
  | { kind: "footer"; section: S; key: unknown };

export interface SectionListProps<S extends Section<unknown>, T = S["data"][number]>
  extends Omit<
    ListProps<T>,
    "each" | "children" | "key" | "itemType" | "numColumns" | "columnWrapperStyle" | "stickyHeaderIndices" | "separator" | "onViewableItemsChanged" | "ref"
  > {
  sections: readonly S[];
  /** Renders an item; `index` is its index in its section. Recycled, as `List`'s rows. */
  children: (item: Accessor<T>, index: Accessor<number>, section: Accessor<S>) => JSX.Element;
  sectionHeader?: (section: Accessor<S>) => JSX.Element;
  sectionFooter?: (section: Accessor<S>) => JSX.Element;
  /** Identifies an item within its section. Default: the item. */
  key?: (item: T, index: number) => unknown;
  /** Between items of a section (not around headers and footers). */
  separator?: (index: Accessor<number>, section: Accessor<S>) => JSX.Element;
  /** Section headers stick to the top until the next pushes them out. Default false, as RN's on Android. */
  stickySectionHeaders?: boolean;
  onViewableItemsChanged?: (info: { viewableItems: ViewToken<T>[]; changed: ViewToken<T>[] }) => void;
  /** Gets the handle: a callback, or (`ref={handle}`) a variable, which Solid's compiler assigns. */
  ref?: SectionListHandle | ((handle: SectionListHandle) => void);
}

export interface SectionListHandle extends ListHandle {
  /** Scrolls to item `itemIndex` of section `sectionIndex` (-1: the section's header). */
  scrollToLocation(location: { sectionIndex: number; itemIndex: number; animated?: boolean }): void;
}

/**
 * RN's `SectionList`, on `List`: sections flattened into rows of three kinds (header, item,
 * footer), recycled only into rows of their own kind (`itemType`).
 */
/** SectionList's React Native names for props this one has under another name. */
const RN_SECTION_LIST_PROPS: Record<string, string> = {
  keyExtractor: "key={(item, index) => …}",
  renderItem: "the child function",
  renderSectionHeader: "sectionHeader={(section) => …}",
  renderSectionFooter: "sectionFooter={(section) => …}",
  ItemSeparatorComponent: "separator={(index, section) => …}",
  stickySectionHeadersEnabled: "stickySectionHeaders",
};

export function SectionList<S extends Section<unknown>>(props: SectionListProps<S>): JSX.Element {
  type T = S["data"][number];
  untrack(() => checkRNPropNames("SectionList", props as unknown as Record<string, unknown>, RN_SECTION_LIST_PROPS));
  const entries = createMemo(() => {
    const out: Entry<T, S>[] = [];
    const sticky: number[] = [];
    const starts: number[] = [];
    props.sections.forEach((section, s) => {
      const id = section.key ?? s;
      starts.push(out.length);
      if (props.sectionHeader) {
        sticky.push(out.length);
        out.push({ kind: "header", section, key: `h:${id}` });
      }
      section.data.forEach((item, index) => {
        const key = props.key ? props.key(item, index) : item;
        out.push({ kind: "item", section, item, index, key: `i:${id}:${String(key)}`, last: index === section.data.length - 1 });
      });
      if (props.sectionFooter) out.push({ kind: "footer", section, key: `f:${id}` });
    });
    return { out, sticky, starts };
  });

  let list: ListHandle | undefined;
  const handle: SectionListHandle = {
    scrollToIndex: ((arg: never, animated?: boolean) => list?.scrollToIndex(arg, animated)) as ListHandle["scrollToIndex"],
    scrollToOffset: ((arg: never, animated?: boolean) => list?.scrollToOffset(arg, animated)) as ListHandle["scrollToOffset"],
    scrollToEnd: ((arg?: never) => list?.scrollToEnd(arg)) as ListHandle["scrollToEnd"],
    scrollToLocation({ sectionIndex, itemIndex, animated }) {
      const { starts } = entries();
      const start = starts[sectionIndex];
      if (start === undefined) return;
      const header = props.sectionHeader ? 1 : 0;
      list?.scrollToIndex(start + header + Math.max(-header, itemIndex), animated);
    },
  };
  // Read once, untracked: `ref={handle}` is a getter the compiler made.
  const ref = untrack(() => props.ref);
  if (typeof ref === "function") ref(handle);

  const sticky = untrack(() => props.stickySectionHeaders === true && props.sectionHeader !== undefined);
  // The rest go to the List; omit reads none of them (a destructure would read each once).
  const rest = omit(props, "sections", "children", "sectionHeader", "sectionFooter", "key", "separator", "stickySectionHeaders", "onViewableItemsChanged", "ref");

  return (
    <List<Entry<T, S>>
      {...(rest as Omit<ListProps<Entry<T, S>>, "each" | "children">)}
      each={entries().out}
      key={(entry) => entry.key}
      itemType={(entry) => entry.kind}
      stickyHeaderIndices={sticky ? entries().sticky : undefined}
      onViewableItemsChanged={
        props.onViewableItemsChanged &&
        ((info) => {
          const map = (tokens: ViewToken<Entry<T, S>>[]) =>
            tokens.flatMap((t) => (t.item.kind === "item" ? [{ ...t, item: t.item.item, index: t.item.index }] : []));
          const changed = map(info.changed);
          if (changed.length) props.onViewableItemsChanged!({ viewableItems: map(info.viewableItems), changed });
        })
      }
      ref={(h) => (list = h)}
    >
      {(entry) => {
        // A row only ever holds entries of its first entry's kind (itemType).
        const kind = untrack(entry).kind;
        const section = () => entry().section;
        if (kind === "header") return props.sectionHeader!(section);
        if (kind === "footer") return props.sectionFooter!(section);
        const item = () => (entry() as Extract<Entry<T, S>, { kind: "item" }>).item;
        const index = () => (entry() as Extract<Entry<T, S>, { kind: "item" }>).index;
        const last = () => (entry() as Extract<Entry<T, S>, { kind: "item" }>).last;
        return (
          <>
            {props.children(item, index, section)}
            <Show when={props.separator && !last()}>{props.separator!(index, section)}</Show>
          </>
        );
      }}
    </List>
  );
}
