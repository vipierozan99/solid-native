import { createContext, createRenderEffect, createSignal, For, onCleanup, Show, untrack, useContext, type Accessor } from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import resolveAssetSource from "react-native/Libraries/Image/resolveAssetSource";
import processColor from "react-native/Libraries/StyleSheet/processColor";
import { nativeComponent, type Style } from "@vipierozan99/solid-native-core";
import { devWarn, addIdleCheck, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { FocusContext, navigatorContext, TabReselectContext } from "./contexts";
import { LinkContext, matchPath, useLinks, type Link, type LinkingConfig } from "./linking";
import { Freeze } from "./freeze";
import { createSlot, restorable, routeState, StateSlotContext, useStateSlot, type NavigationState, type StateSlot } from "./state";

/**
 * Native bottom tabs: react-native-screens' tabs host (`RNSTabsHostAndroid`, a Material
 * BottomNavigationView, on Android; UITabBarController on iOS, unbuilt), without its React code.
 *
 *   RNSTabsHostAndroid        the bar, and the selected tab's content
 *     RNSTabsScreenAndroid    one per tab: its bar item's props, and its content
 *
 * Native holds the selection. JS asks for a tab with `navStateRequest` (the key, and the
 * provenance of the last state native reported); native reports every change, the user's taps
 * included, as `onTabSelected`, with the state's new provenance.
 */

const TabsHost = nativeComponent("RNSTabsHostAndroid", { colors: ["nativeContainerBackgroundColor"] });
const TabsScreen = nativeComponent("RNSTabsScreenAndroid");

/** Each tab's params, by name. Tabs take none for now: `{ home: undefined; settings: undefined }`. */
export type TabRoutes = Record<string, undefined>;

/** A tab's icon: an image (`require("./home.png")` or `{ uri }`), or an Android drawable by name. */
export type TabIcon = number | { uri: string; width?: number; height?: number; scale?: number } | { drawable: string };

/** A tab's look. Names follow React Navigation's bottom tabs where they overlap. */
export interface TabOptions {
  /**
   * Freezes the tab's content while another tab is selected (docs/navigation.md, "Hidden
   * screens"). Read when the tabs are made. Default false.
   */
  freezeOnBlur?: boolean;
  /** The bar item's label. */
  title?: string;
  icon?: TabIcon;
  /** Its icon while selected; `icon` when unset. */
  selectedIcon?: TabIcon;
  /** A badge on the item: text, or `""` for a dot. Unset: none. */
  badge?: string;
  /** The selected item's label and icon color. */
  tabBarActiveTintColor?: string;
  /** The other items' label and icon color. */
  tabBarInactiveTintColor?: string;
  tabBarBackgroundColor?: string;
  /** The pill behind the selected item's icon (Material 3); `false` hides it. */
  tabBarActiveIndicatorColor?: string | false;
  /** When labels show: `"auto"` (the platform's), `"selected"`, `"labeled"`, `"unlabeled"`. */
  tabBarLabelVisibility?: "auto" | "selected" | "labeled" | "unlabeled";
  /** The item's `testID`, for tests (the tab's content has its own). */
  tabBarItemTestID?: string;
  /** Read by TalkBack for the item. */
  tabBarAccessibilityLabel?: string;
  /** Tapping the selected item again pops the stack in it to its first screen, and scrolls to the top (default true). */
  popToTopOnReselect?: boolean;
}

export interface TabDefinition {
  component: () => JSX.Element;
  options?: TabOptions;
}

export interface TabsNavigation<R extends TabRoutes = TabRoutes> {
  /** The selected tab's name. */
  selected(): keyof R & string;
  /** Selects a tab, as a tap on its item would. */
  select(name: keyof R & string): void;
  /** Merges into the options of the tab it was read in (the selected one outside a tab). */
  setOptions(options: TabOptions): void;
  /** Whether the tab it was read in is the selected one. */
  isFocused(): boolean;
}

export interface TabsProps<R extends TabRoutes> {
  /** The tabs, in the bar's order. */
  screens: { [K in keyof R]: TabDefinition };
  /** The tab selected first. Default: the first. */
  initial?: keyof R & string;
  /** Every tab's defaults; a tab's own options override them. */
  screenOptions?: TabOptions;
  /** Hides the bar (the selected tab's content stays). */
  tabBarHidden?: boolean;
  /**
   * Mounts a tab's content when it's first selected, not up front (default true). Once mounted,
   * a tab stays mounted, with its state, while the others are shown.
   */
  lazy?: boolean;
  /**
   * Android's system Back on a tab other than the first selected one goes back to it (default
   * true), as React Navigation's `backBehavior: "initialRoute"`. A stack in the tab pops first.
   */
  handleBack?: boolean;
  /** Deep links: each tab's path. A link selects the tab, and the rest goes to the navigators inside it. */
  linking?: LinkingConfig<R>;
  style?: Style;
  testID?: string;
}

const TabsContext = createContext<{ nav: TabsNavigation; tab?: string } | null>(null);

/** The enclosing tabs' navigation, from inside a tab (or anything it renders). */
export function useTabs<R extends TabRoutes = TabRoutes>(): TabsNavigation<R> {
  return navigatorContext(TabsContext, "useTabs", "a <Tabs> tab").nav as unknown as TabsNavigation<R>;
}


interface Tab {
  name: string;
  options: Accessor<TabOptions>;
  setOptions: (options: TabOptions) => void;
  link: Accessor<Link | null>;
  setLink: (link: Link | null) => void;
  reselected: Set<() => void>;
  /** Where a navigator in its content saves its state (state.tsx), and that state. */
  child: { slot: StateSlot; state: Accessor<NavigationState | undefined> };
}

interface TabSelectedEvent {
  selectedScreenKey: string;
  provenance: number;
  isRepeated: boolean;
  hasTriggeredSpecialEffect: boolean;
  actionOrigin: string;
}

export function Tabs<R extends TabRoutes>(props: TabsProps<R>): JSX.Element {
  // Read once, at creation: untracked, so reactive props (a spread's) don't warn about it.
  const definitions = untrack(() => props.screens) as Record<string, TabDefinition>;
  const names = Object.keys(definitions);
  if (names.length === 0) throw new Error("<Tabs>: `screens` needs a tab.");
  const first = untrack(() => props.initial) ?? names[0]!;
  if (!definitions[first]) throw new Error(`<Tabs>: no tab named "${first}".`);

  // A NavigationContainer's saved state, if it fits these tabs: the selected one, and the
  // opened ones' contents.
  const slot = useStateSlot();
  const restored = restorable(slot, "tabs", definitions);
  const savedRoute = (name: string) => restored?.routes.find((r) => r.name === name);
  const start = restored?.selected ?? first;

  const tabs: Tab[] = names.map((name) => {
    const [own, setOwn] = createSignal<TabOptions>({}, { ownedWrite: true });
    const [link, setLink] = createSignal<Link | null>(null, { ownedWrite: true });
    return {
      name,
      options: () => ({ ...props.screenOptions, ...definitions[name]!.options, ...own() }),
      setOptions: (options) => setOwn((prev) => ({ ...prev, ...options })),
      link,
      setLink,
      reselected: new Set(),
      child: createSlot(savedRoute(name)?.state),
    };
  });
  const byName = new Map(tabs.map((t) => [t.name, t]));

  // What native last reported, and what JS last asked for (it sends the provenance it's based on).
  // Written by a link's effect too (deep links), hence ownedWrite.
  const [selected, setSelected] = createSignal(start, { ownedWrite: true });
  let provenance = 0;
  const [request, setRequest] = createSignal({ selectedScreenKey: start, baseProvenance: provenance }, { ownedWrite: true });
  const [visited, setVisited] = createSignal(new Set([start, ...(restored?.routes.map((r) => r.name) ?? [])]), { ownedWrite: true });
  slot?.report(() => ({
    type: "tabs",
    selected: selected(),
    routes: tabs.filter((t) => visited().has(t.name)).map((t) => routeState(t.name, undefined, t.child.state())),
  }));
  // A JS selection native hasn't reported yet: the end-to-end tests' idle() waits for it.
  let pending: string | undefined;
  onCleanup(addIdleCheck("tab selection", () => pending !== undefined));

  const show = (name: string) => {
    setSelected(name);
    if (!untrack(visited).has(name)) setVisited((v) => new Set([...v, name]));
  };
  const select = (name: string) => {
    if (!byName.has(name)) throw new Error(`<Tabs>: no tab named "${name}".`);
    if (untrack(selected) === name) return;
    pending = name;
    show(name);
    setRequest({ selectedScreenKey: name, baseProvenance: provenance });
  };
  const onTabSelected = (event: NativeSyntheticEvent) => {
    const e = event.nativeEvent as unknown as TabSelectedEvent;
    provenance = e.provenance;
    if (pending === e.selectedScreenKey) pending = undefined;
    if (e.isRepeated) {
      const tab = byName.get(e.selectedScreenKey);
      if (tab && tab.options().popToTopOnReselect !== false) for (const listener of tab.reselected) listener();
      return;
    }
    show(e.selectedScreenKey);
  };

  const outerFocus = useContext(FocusContext);
  const focused = (tab: Tab) => outerFocus() && selected() === tab.name;
  const navFor = (tab?: Tab): TabsNavigation => ({
    selected: () => selected(),
    select,
    setOptions: (options) => (tab ?? byName.get(untrack(selected))!).setOptions(options),
    isFocused: () => (tab ? focused(tab) : outerFocus()),
  });

  // Deep links: select the linked tab; the rest of the path goes to the navigators inside it.
  const links = useLinks(props.linking as LinkingConfig | undefined);
  createRenderEffect(links, (link) => {
    if (!link || !props.linking) return;
    const match = matchPath(link.path, props.linking.screens as Record<string, never>);
    if (!match) {
      devWarn("SN_UNMATCHED_LINK", `<Tabs>: no tab's path matches the link "${link.path}".`, { key: link.path });
      return;
    }
    byName.get(match.name)!.setLink({ path: match.rest, seq: link.seq, initial: link.initial });
    select(match.name);
  });

  {
    // Registered before the stacks inside the tabs (they mount after), so they get Back first.
    // handleBack is read at each press, so it can change.
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (props.handleBack === false || untrack(selected) === first) return false;
      select(first);
      return true;
    });
    onCleanup(() => subscription.remove());
  }

  return (
    <TabsHost
      testID={props.testID}
      style={[FILL, props.style]}
      navStateRequest={request()}
      onTabSelected={onTabSelected}
      tabBarHidden={props.tabBarHidden ?? false}
    >
      <For each={tabs}>
        {(tab) => {
          const options = tab.options;
          const Component = definitions[tab.name]!.component;
          return (
            <TabsScreen
              collapsable={false}
              style={SCREEN}
              screenKey={tab.name}
              title={options().title ?? tab.name}
              badgeValue={options().badge}
              tabBarItemTestID={options().tabBarItemTestID}
              tabBarItemAccessibilityLabel={options().tabBarAccessibilityLabel}
              specialEffects={{ repeatedTabSelection: { popToRoot: false, scrollToTop: options().popToTopOnReselect !== false } }}
              {...iconProps(options().icon, options().selectedIcon)}
              standardAppearance={appearance(options())}
            >
              <Show when={props.lazy === false || visited().has(tab.name)}>
                <TabsContext value={{ nav: navFor(tab), tab: tab.name }}>
                  <TabReselectContext
                    value={(listener) => {
                      tab.reselected.add(listener);
                      onCleanup(() => tab.reselected.delete(listener));
                    }}
                  >
                    <FocusContext value={() => focused(tab)}>
                    <LinkContext value={tab.link}>
                      <StateSlotContext value={tab.child.slot}>
                        {untrack(() => options().freezeOnBlur) ? (
                          <Freeze frozen={() => selected() !== tab.name}>
                            <Component />
                          </Freeze>
                        ) : (
                          <Component />
                        )}
                      </StateSlotContext>
                    </LinkContext>
                    </FocusContext>
                  </TabReselectContext>
                </TabsContext>
              </Show>
            </TabsScreen>
          );
        }}
      </For>
    </TabsHost>
  );
}


function iconProps(icon: TabIcon | undefined, selectedIcon: TabIcon | undefined): Record<string, unknown> {
  const one = (i: TabIcon | undefined) => {
    if (i === undefined) return {};
    if (typeof i === "object" && "drawable" in i) return { drawable: i.drawable };
    return { image: resolveAssetSource(i as never) ?? undefined };
  };
  const normal = one(icon);
  const chosen = selectedIcon === undefined ? {} : one(selectedIcon);
  return {
    drawableIconResourceName: normal.drawable,
    imageIconResource: normal.image,
    selectedDrawableIconResourceName: chosen.drawable,
    selectedImageIconResource: chosen.image,
  };
}

/** The bar's look for a tab (`standardAppearance`): colors as native ints, as react-native-screens' JS sends them. */
function appearance(o: TabOptions): Record<string, unknown> | undefined {
  const color = (c: string | undefined) => (c === undefined ? undefined : processColor(c));
  const active = color(o.tabBarActiveTintColor);
  const inactive = color(o.tabBarInactiveTintColor);
  const out: Record<string, unknown> = {
    tabBarBackgroundColor: color(o.tabBarBackgroundColor),
    tabBarItemLabelVisibilityMode: o.tabBarLabelVisibility,
    normal: inactive === undefined ? undefined : { tabBarItemTitleFontColor: inactive, tabBarItemIconColor: inactive },
    selected: active === undefined ? undefined : { tabBarItemTitleFontColor: active, tabBarItemIconColor: active },
    tabBarItemActiveIndicatorColor: o.tabBarActiveIndicatorColor === false ? undefined : color(o.tabBarActiveIndicatorColor),
    tabBarItemActiveIndicatorEnabled: o.tabBarActiveIndicatorColor === false ? false : undefined,
  };
  for (const key in out) if (out[key] === undefined) delete out[key];
  return Object.keys(out).length > 0 ? out : undefined;
}

const FILL = { flex: 1, width: "100%", height: "100%" } as const;
// As react-native-screens' own TabsScreen: native sizes the selected screen's view to the space
// above the bar.
const SCREEN = { position: "absolute", flex: 1, width: "100%", height: "100%" } as const;
