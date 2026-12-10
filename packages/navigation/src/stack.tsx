import { createContext, createMemo, createRenderEffect, createSignal, For, onCleanup, Show, untrack, useContext, type Accessor } from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import { nativeComponent, SharedTransitionScopeContext, type SharedTransitionGroup, type Style } from "@vipierozan99/solid-native-core";
import { devWarn, addIdleCheck, type HostNode, type JSX, type NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import { FocusContext, navigatorContext, screensOf, TabReselectContext } from "./contexts";
import { LinkContext, matchPath, useLinks, type Link, type LinkingConfig } from "./linking";
import { Freeze } from "./freeze";
import { createSlot, restorable, routeState, StateSlotContext, useStateSlot, type NavigationState, type StateSlot } from "./state";

/**
 * A native stack: each screen is a native screen in react-native-screens' stack (a fragment
 * with a Material toolbar on Android, a UINavigationController entry on iOS), so pushes, pops,
 * the header and the back gesture are the platform's own. The composition is the one
 * react-native-screens' own ScreenStackItem renders, without its React components:
 *
 *   RNSScreenStack
 *     RNSScreen (one per entry)
 *       RNSScreenContentWrapper   the screen's component
 *       RNSScreenStackHeaderConfig  the header (never a screen's first child)
 *
 * JS owns the stack: a push or pop changes `entries`, and native animates the difference.
 * Native-initiated pops (iOS's back button and swipe, a modal swiped down) come back as
 * `onDismissed`; Android's toolbar arrow as `onHeaderBackButtonClicked`, and its system Back
 * through BackHandler.
 */

// react-native-screens' module, which its own JS loads on import. On Android it installs the
// listener that tells a popped screen it's going before Fabric removes its views, so the screen
// keeps them for its exit animation; without it, a popped screen slides out empty.
void (globalThis as { nativeModuleProxy?: Record<string, unknown> }).nativeModuleProxy?.RNSModule;

const ScreenStack = nativeComponent("RNSScreenStack");
const Screen = nativeComponent("RNSScreen");
const ScreenContentWrapper = nativeComponent("RNSScreenContentWrapper");
const HeaderConfig = nativeComponent("RNSScreenStackHeaderConfig", {
  colors: ["color", "titleColor", "largeTitleColor", "largeTitleBackgroundColor"],
});
/** A view in the header: `type` says where (`left`, `center`, `right`, `searchBar`, `back`). */
const HeaderSubview = nativeComponent("RNSScreenStackHeaderSubview");
const SearchBar = nativeComponent("RNSSearchBar", {
  colors: ["barTintColor", "tintColor", "textColor", "hintTextColor", "headerIconColor"],
});

/** What a header view's function gets. */
export interface HeaderItemProps {
  /** `headerTintColor`. */
  readonly tintColor?: string;
}

/** The search bar in the header (react-native-screens' SearchBar), as React Navigation's `headerSearchBarOptions`. */
export interface SearchBarOptions {
  placeholder?: string;
  autoCapitalize?: "none" | "words" | "sentences" | "characters" | "systemDefault";
  autoFocus?: boolean;
  /** Android: the keyboard (`text`, `number`, `phone`, `email`). */
  inputType?: "text" | "number" | "phone" | "email";
  textColor?: string;
  tintColor?: string;
  barTintColor?: string;
  /** Android: the placeholder's color. */
  hintTextColor?: string;
  /** Android: the search and close icons' color. */
  headerIconColor?: string;
  /** Android: the search icon in the placeholder (default true). */
  shouldShowHintSearchIcon?: boolean;
  /** Android: Back closes the search bar first (default), unless this is true. */
  disableBackButtonOverride?: boolean;
  /** iOS: the cancel button's text; whether it hides when scrolling; and more (react-native-screens' props). */
  cancelButtonText?: string;
  hideWhenScrolling?: boolean;
  obscureBackground?: boolean;
  hideNavigationBar?: boolean;
  placement?: "automatic" | "inline" | "stacked" | "integrated" | "integratedButton" | "integratedCentered";
  onChangeText?: (event: NativeSyntheticEvent) => void;
  onSearchButtonPress?: (event: NativeSyntheticEvent) => void;
  onFocus?: (event: NativeSyntheticEvent) => void;
  onBlur?: (event: NativeSyntheticEvent) => void;
  onCancelButtonPress?: (event: NativeSyntheticEvent) => void;
  /** Android: the search bar opened (its icon tapped). */
  onOpen?: (event: NativeSyntheticEvent) => void;
  /** Android: it closed. */
  onClose?: (event: NativeSyntheticEvent) => void;
  ref?: (handle: SearchBarHandle) => void;
}

export interface SearchBarHandle {
  focus(): void;
  blur(): void;
  clearText(): void;
  setText(text: string): void;
  /** iOS. */
  toggleCancelButton(show: boolean): void;
  cancelSearch(): void;
}

/** Each route's params, by name: `{ home: undefined; profile: { id: string } }`. */
export type Routes = Record<string, object | undefined>;

export type Presentation = "push" | "modal" | "transparentModal" | "containedModal" | "containedTransparentModal" | "fullScreenModal" | "formSheet" | "pageSheet";
export type StackAnimation = "default" | "flip" | "simple_push" | "none" | "fade" | "fade_from_bottom" | "slide_from_right" | "slide_from_left" | "slide_from_bottom" | "ios_from_right" | "ios_from_left";

/** A screen's look and behavior. Names follow React Navigation's native stack where they overlap. */
export interface ScreenOptions {
  /**
   * Freezes the screen's content while another covers it (docs/navigation.md, "Hidden
   * screens"): its changes wait on the JS side, and native gets them when it's on top again.
   * Read when the screen is made. Default false.
   */
  freezeOnBlur?: boolean;
  title?: string;
  /** `false` hides the header. */
  headerShown?: boolean;
  headerStyle?: { backgroundColor?: string };
  /** The back button's and the header buttons' color, and the title's unless `headerTitleStyle.color` is set. */
  headerTintColor?: string;
  headerTitleStyle?: { color?: string; fontSize?: number; fontWeight?: string; fontFamily?: string };
  headerShadowVisible?: boolean;
  headerBackVisible?: boolean;
  /** iOS: the back button's text. */
  headerBackTitle?: string;
  /** The header over the content instead of above it. */
  headerTransparent?: boolean;
  presentation?: Presentation;
  animation?: StackAnimation;
  /** iOS: the swipe back; for modals, the swipe down. */
  gestureEnabled?: boolean;
  /** The screen's content view. Defaults to a white, flex: 1 view. */
  contentStyle?: Style;
  /** Any other RNSScreenStackHeaderConfig prop, as it is (its spec in react-native-screens). */
  headerConfig?: Record<string, unknown>;
  /** Views at the header's start (in place of the back button on Android, unless `headerBackVisible`). */
  headerLeft?: (props: HeaderItemProps) => JSX.Element;
  /** Views at the header's end: buttons, a menu. */
  headerRight?: (props: HeaderItemProps) => JSX.Element;
  /** The title as text (over `title`), or a view in its place. */
  headerTitle?: string | ((props: HeaderItemProps & { children: string }) => JSX.Element);
  /** A search bar in the header: on Android, a search icon that opens it over the toolbar. */
  headerSearchBarOptions?: SearchBarOptions;
}

export interface ScreenProps<P> {
  params: P;
}

export interface ScreenDefinition<P> {
  component: (props: ScreenProps<P>) => JSX.Element;
  options?: ScreenOptions | ((params: P) => ScreenOptions);
}

/** `push`/`replace`/`navigate` arguments for route `K`: the params are optional when the route's may be undefined. */
export type RouteArgs<R extends Routes, K extends keyof R> = undefined extends R[K] ? [name: K, params?: R[K]] : [name: K, params: R[K]];

export interface Navigation<R extends Routes = Routes> {
  push<K extends keyof R & string>(...args: RouteArgs<R, K>): void;
  /**
   * Goes back to the screen with this name and params if it's in the stack, else pushes it (as
   * a deep link does, and React Navigation's `navigate` did before 7).
   */
  navigate<K extends keyof R & string>(...args: RouteArgs<R, K>): void;
  /**
   * Back, as the header's arrow: pops this stack's top screen, or when it's this stack's first,
   * goes back in the stack around it (a stack in a screen of another). Nothing to go back to:
   * nothing happens.
   */
  goBack(): void;
  /** Pops `count` screens (default 1), never the first. */
  pop(count?: number): void;
  popToTop(): void;
  /** Replaces this stack's top screen. */
  replace<K extends keyof R & string>(...args: RouteArgs<R, K>): void;
  /**
   * Merges into the params of the screen it was read in (the top one outside a screen). Its
   * `props.params` and `options(params)` follow.
   */
  setParams(params: Partial<NonNullable<R[keyof R]>> & object): void;
  /** Merges into the options of the screen it was read in (the top one outside a screen). */
  setOptions(options: ScreenOptions): void;
  canGoBack(): boolean;
  /** Whether the screen it was read in is the top one. */
  isFocused(): boolean;
  /** The stack's routes, bottom first. */
  routes(): { key: string; name: keyof R & string; params: unknown }[];
}

interface Entry {
  key: string;
  name: string;
  /** Reactive: `setParams` changes them. */
  readonly params: unknown;
  setParams: (params: object) => void;
  options: Accessor<ScreenOptions>;
  setOptions: (options: ScreenOptions) => void;
  /** What's left of a link that led here, for the navigators inside the screen. */
  link: Accessor<Link | null>;
  setLink: (link: Link | null) => void;
  /** Opened by the URL the app started with: shown without animating, until it has appeared. */
  instant: Accessor<boolean>;
  setInstant: (instant: boolean) => void;
  /** Where a navigator in its screen saves its state (state.tsx), and that state. */
  child: { slot: StateSlot; state: Accessor<NavigationState | undefined> };
}

const NavigationContext = createContext<{ nav: Navigation; entry?: Entry } | null>(null);

/** The enclosing stack's navigation, from inside a screen (or anything a screen renders). */
export function useNavigation<R extends Routes = Routes>(): Navigation<R> {
  return navigatorContext(NavigationContext, "useNavigation", "a <Stack> screen").nav as unknown as Navigation<R>;
}

export interface StackProps<R extends Routes> {
  screens: { [K in keyof R]: ScreenDefinition<R[K]> };
  /**
   * The first screen: its name, or its name and params. Or several, bottom first, for a stack
   * that opens deep (a link to a detail, with its list under it for Back). Default: the first
   * screen in `screens`, as for `Tabs` and `Drawer`.
   */
  initial?: InitialRoute<R> | InitialRoute<R>[];
  /** Every screen's defaults; a screen's own options override them. */
  screenOptions?: ScreenOptions;
  style?: Style;
  /** Android's system Back pops this stack while it can (default true). */
  handleBack?: boolean;
  /**
   * Deep links (docs/navigation.md, "Deep links"): each screen's path. A link to a screen in the
   * stack goes back to it; to another, pushes it. With `prefixes`, the stack follows the app's
   * URLs; without, the rest of the link its parent screen was opened with.
   */
  linking?: LinkingConfig<R>;
}

/** The stack's first route: a name, or a name and its params. */
export type InitialRoute<R extends Routes> = (keyof R & string) | { name: keyof R & string; params?: unknown };

let nextKey = 0;
/** Presentations that show the screen under them. */
const TRANSPARENT = new Set<string>(["transparentModal", "containedTransparentModal"]);

export function Stack<R extends Routes>(props: StackProps<R>): JSX.Element {
  // Read once, at creation: untracked, so reactive props (a spread's) don't warn about it.
  const screens = screensOf<ScreenDefinition<unknown>>("Stack", props);
  // The stack this one is in a screen of, for goBack from this one's first screen.
  const parent = useContext(NavigationContext);
  const entry = (name: string, params: unknown, saved?: NavigationState): Entry => {
    const definition = screens[name];
    if (!definition) throw new Error(`<Stack>: no screen named "${name}" (its screens: ${Object.keys(screens).join(", ")}).`);
    const [own, setOwn] = createSignal<ScreenOptions>({}, { ownedWrite: true });
    const [link, setLink] = createSignal<Link | null>(null, { ownedWrite: true });
    const [instant, setInstant] = createSignal(false, { ownedWrite: true });
    const [current, setCurrent] = createSignal<unknown>(params, { ownedWrite: true });
    const options = definition.options;
    return {
      key: `${name}-${++nextKey}`,
      name,
      get params() {
        return current();
      },
      setParams: (next) => setCurrent((prev: unknown) => ({ ...(prev as object), ...next })),
      options: () => ({ ...props.screenOptions, ...(typeof options === "function" ? options(current()) : options), ...own() }),
      setOptions: (options) => setOwn((prev) => ({ ...prev, ...options })),
      link,
      setLink,
      instant,
      setInstant,
      child: createSlot(saved),
    };
  };
  const initialRoutes = untrack(() => props.initial) ?? Object.keys(screens)[0];
  if (initialRoutes === undefined) throw new Error("<Stack>: `screens` is empty.");
  const initial = (Array.isArray(initialRoutes) ? initialRoutes : [initialRoutes]).map((r) => (typeof r === "string" ? { name: r, params: undefined } : r));
  if (initial.length === 0) throw new Error("<Stack>: `initial` needs a screen.");
  for (const r of initial) if (!(r.name in screens)) throw new Error(`<Stack>: \`initial\` names "${r.name}", which isn't in \`screens\` (${Object.keys(screens).join(", ")}).`);
  // A NavigationContainer's saved state, if it fits these screens; else `initial`.
  const slot = useStateSlot();
  const restored = restorable(slot, "stack", screens);
  const first = restored ? restored.routes.map((r) => entry(r.name, r.params, r.state)) : initial.map((r) => entry(r.name, r.params));
  // Written by a link's effect too (deep links), hence ownedWrite.
  const [entries, setList] = createSignal<Entry[]>(first, { ownedWrite: true });
  slot?.report(() => ({ type: "stack", routes: entries().map((e) => routeState(e.name, e.params, e.child.state())) }));
  // The latest push or pop, by screen key: a shared transition tag matches only in one screen or
  // between these two (SharedTransitionScopeContext), not in a screen further down.
  let transition: { from: string; to: string } | undefined;
  // The screen a push or pop brought to the top, until native says it appeared (its transition
  // ended): the end-to-end tests' idle() waits for it.
  let appearing: string | undefined;
  // The screen that last appeared (its transition ended): screens under it can freeze.
  const [appeared, setAppeared] = createSignal<string | undefined>(undefined, { ownedWrite: true });
  onCleanup(addIdleCheck("screen transition", () => appearing !== undefined));
  const setEntries = (change: (list: Entry[]) => Entry[]) =>
    setList((list) => {
      const next = change(list);
      const from = list.at(-1)!.key;
      const to = next.at(-1)!.key;
      if (from !== to) {
        transition = { from, to };
        // Not for a screen the app's first URL opened: it doesn't animate, and when it's in a
        // screen of another stack that's still coming in, react-native-screens leaves its
        // onAppear to that screen's, which may never come.
        if (!untrack(next.at(-1)!.instant)) appearing = to;
      }
      return next;
    });
  const group: SharedTransitionGroup = {
    matches: (a, b) =>
      a === b || (transition !== undefined && ((a === transition.from && b === transition.to) || (a === transition.to && b === transition.from))),
  };

  const pop = (count = 1) => setEntries((list) => (list.length > 1 ? list.slice(0, Math.max(1, list.length - count)) : list));
  /** Native removed `key` (and what was above it). */
  const dismissed = (key: string) =>
    setEntries((list) => {
      const index = list.findIndex((e) => e.key === key);
      return index > 0 ? list.slice(0, index) : list;
    });
  const outerFocus = useContext(FocusContext);
  const focused = (self: Entry) => outerFocus() && entries().at(-1) === self;
  const navFor = (self?: Entry): Navigation => ({
    push: (name: string, params?: unknown) => setEntries((list) => [...list, entry(name, params)]),
    navigate: (name: string, params?: unknown) =>
      setEntries((list) => {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i]!.name === name && sameParams(list[i]!.params, params)) return list.slice(0, i + 1);
        }
        return [...list, entry(name, params)];
      }),
    goBack: () => {
      if (untrack(entries).length > 1) pop();
      else parent?.nav.goBack();
    },
    pop,
    popToTop: () => setEntries((list) => list.slice(0, 1)),
    replace: (name: string, params?: unknown) => setEntries((list) => [...list.slice(0, -1), entry(name, params)]),
    setOptions: (options) => (self ?? entries().at(-1)!).setOptions(options),
    setParams: (params) => (self ?? untrack(entries).at(-1)!).setParams(params),
    canGoBack: () => entries().length > 1,
    isFocused: () => (self ? focused(self) : outerFocus()),
    routes: () => entries().map(({ key, name, params }) => ({ key, name, params })),
  });

  /**
   * Whether `e` can't be seen: a screen above it that isn't transparent covers it, and the top
   * screen has finished appearing (during a push both show).
   */
  const covered = (e: Entry): boolean => {
    const list = entries();
    const index = list.indexOf(e);
    const top = list.at(-1)!;
    if (index < 0 || e === top || !(appeared() === top.key || top.instant())) return false;
    return list.slice(index + 1).some((above) => !TRANSPARENT.has(above.options().presentation ?? "push"));
  };

  // The tab this stack is in was tapped again: back to the first screen.
  useContext(TabReselectContext)?.(() => setEntries((list) => list.slice(0, 1)));

  // Deep links: go back to the linked screen if it's in the stack, else push it; the rest of the
  // path goes to the navigators inside it.
  const links = useLinks(props.linking as LinkingConfig | undefined);
  createRenderEffect(links, (link) => {
    if (!link || !props.linking) return;
    const match = matchPath(link.path, props.linking.screens as Record<string, never>);
    if (!match) {
      devWarn("SN_UNMATCHED_LINK", `<Stack>: no screen's path matches the link "${link.path}".`, { key: link.path });
      return;
    }
    const list = untrack(entries);
    const index = untrack(() => list.findIndex((e) => e.name === match.name && sameParams(e.params, match.params)));
    const rest = { path: match.rest, seq: link.seq, initial: link.initial };
    if (index >= 0) {
      list[index]!.setLink(rest);
      if (index < list.length - 1) setEntries((current) => current.slice(0, index + 1));
      return;
    }
    const next = entry(match.name, match.params);
    next.setLink(rest);
    if (link.initial) next.setInstant(true);
    setEntries((current) => [...current, next]);
  });

  {
    // The latest listener runs first: a stack inside a screen of this one gets Back before it.
    // handleBack is read at each press, so it can change (a screen with unsaved edits).
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (props.handleBack === false || entries().length < 2) return false;
      pop();
      return true;
    });
    onCleanup(() => subscription.remove());
  }

  return (
    <ScreenStack style={[{ flex: 1 }, props.style]}>
      <For each={entries()}>
        {(e) => {
          const options = e.options;
          const Component = screens[e.name]!.component;
          return (
            <Screen
              style={ABSOLUTE_FILL}
              screenId={e.key}
              // 2: active. A native stack's screens stay active below the top; native shows the top.
              activityState={2}
              stackPresentation={options().presentation ?? "push"}
              stackAnimation={e.instant() ? "none" : (options().animation ?? "default")}
              gestureEnabled={options().gestureEnabled ?? true}
              // Android's toolbar arrow asks JS (onHeaderBackButtonClicked) instead of popping
              // natively, so JS pops first, as for system Back: shared transitions start in the
              // commit that removes the screen, before its exit animation.
              nativeBackButtonDismissalEnabled={false}
              gestureResponseDistance={NO_GESTURE_DISTANCE}
              onDismissed={() => dismissed(e.key)}
              onHeaderBackButtonClicked={() => dismissed(e.key)}
              onAppear={() => {
                if (appearing === e.key) appearing = undefined;
                setAppeared(e.key);
                e.setInstant(false);
              }}
              // react-native-screens always passes these to a native stack's screens.
              onTransitionProgress={noop}
              onGestureCancel={noop}
            >
              <ScreenContentWrapper style={[CONTENT, options().contentStyle]}>
                <NavigationContext value={{ nav: navFor(e), entry: e }}>
                  <FocusContext value={() => focused(e)}>
                  <LinkContext value={e.link}>
                    <TabReselectContext value={null}>
                      <SharedTransitionScopeContext value={{ group, key: e.key }}>
                        <StateSlotContext value={e.child.slot}>
                          {untrack(() => options().freezeOnBlur) ? (
                            <Freeze frozen={() => covered(e)}>
                              <Component params={e.params} />
                            </Freeze>
                          ) : (
                            <Component params={e.params} />
                          )}
                        </StateSlotContext>
                      </SharedTransitionScopeContext>
                    </TabReselectContext>
                  </LinkContext>
                  </FocusContext>
                </NavigationContext>
              </ScreenContentWrapper>
              <HeaderConfig style={HEADER_CONFIG} pointerEvents="box-none" {...headerConfig(options())}>
                <HeaderViews options={options} />
              </HeaderConfig>
            </Screen>
          );
        }}
      </For>
    </ScreenStack>
  );
}

/**
 * The header's own views, as react-native-screens' ScreenStackHeaderLeftView, CenterView,
 * RightView and SearchBarView render them. Each is made again only when its function changes.
 */
function HeaderViews(props: { options: Accessor<ScreenOptions> }): JSX.Element {
  const item: HeaderItemProps = {
    get tintColor() {
      return props.options().headerTintColor;
    },
  };
  const left = createMemo(() => props.options().headerLeft);
  const right = createMemo(() => props.options().headerRight);
  const center = createMemo(() => {
    const title = props.options().headerTitle;
    return typeof title === "function" ? title : undefined;
  });
  const search = createMemo(() => props.options().headerSearchBarOptions);
  return (
    <>
      <Show when={left()} keyed>
        {(render) => (
          <HeaderSubview type="left" style={SUBVIEW}>
            {untrack(() => render(item))}
          </HeaderSubview>
        )}
      </Show>
      <Show when={center()} keyed>
        {(render) => (
          <HeaderSubview type="center" style={[SUBVIEW, { flexShrink: 1 }]}>
            {untrack(() =>
              render({
                get tintColor() {
                  return item.tintColor;
                },
                get children() {
                  return props.options().title ?? "";
                },
              }),
            )}
          </HeaderSubview>
        )}
      </Show>
      <Show when={right()} keyed>
        {(render) => (
          <HeaderSubview type="right" style={SUBVIEW}>
            {untrack(() => render(item))}
          </HeaderSubview>
        )}
      </Show>
      <Show when={search()}>
        {(options) => (
          <HeaderSubview type="searchBar" style={SUBVIEW}>
            <SearchBar {...searchBarProps(options())} />
          </HeaderSubview>
        )}
      </Show>
    </>
  );
}

function searchBarProps(o: SearchBarOptions): Record<string, unknown> {
  const { onFocus, onBlur, ref, obscureBackground, hideNavigationBar, ...rest } = o;
  return {
    ...rest,
    obscureBackground: optional(obscureBackground),
    hideNavigationBar: optional(hideNavigationBar),
    onSearchFocus: onFocus,
    onSearchBlur: onBlur,
    ref:
      ref &&
      ((node: HostNode) =>
        ref({
          focus: () => node.dispatchCommand("focus", []),
          blur: () => node.dispatchCommand("blur", []),
          clearText: () => node.dispatchCommand("clearText", []),
          setText: (text) => node.dispatchCommand("setText", [text]),
          toggleCancelButton: (show) => node.dispatchCommand("toggleCancelButton", [show]),
          cancelSearch: () => node.dispatchCommand("cancelSearch", []),
        })),
  };
}

/** react-native-screens' OptionalBoolean. */
const optional = (value: boolean | undefined) => (value === undefined ? "undefined" : value ? "true" : "false");

function headerConfig(o: ScreenOptions): Record<string, unknown> {
  const title = o.headerTitleStyle;
  return {
    title: (typeof o.headerTitle === "string" ? o.headerTitle : o.title) ?? "",
    hidden: o.headerShown === false,
    backgroundColor: o.headerStyle?.backgroundColor,
    color: o.headerTintColor,
    titleColor: title?.color ?? o.headerTintColor,
    titleFontSize: title?.fontSize === undefined ? undefined : Math.round(title.fontSize),
    titleFontWeight: title?.fontWeight,
    titleFontFamily: title?.fontFamily,
    hideShadow: o.headerShadowVisible === false,
    hideBackButton: o.headerBackVisible === false,
    backTitle: o.headerBackTitle,
    translucent: o.headerTransparent ?? false,
    // Android: the toolbar pads itself below the status bar (apps draw edge to edge).
    consumeTopInset: true,
    ...o.headerConfig,
  };
}


/** Params equal enough for a link to mean the same screen: same keys, values equal as strings. */
export function sameParams(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const x = (a ?? {}) as Record<string, unknown>;
  const y = (b ?? {}) as Record<string, unknown>;
  const keys = Object.keys(x);
  if (keys.length !== Object.keys(y).length) return false;
  return keys.every((key) => String(x[key]) === String(y[key]));
}

const noop = (_: NativeSyntheticEvent) => {};
// react-native-screens' own: the header's subviews lay out in a row, each at its content's size.
const HEADER_CONFIG = { position: "absolute", width: "100%", flexDirection: "row", justifyContent: "space-between" } as const;
const SUBVIEW = { flexDirection: "row", alignItems: "center", justifyContent: "center" } as const;
const ABSOLUTE_FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;
const CONTENT = { flex: 1, backgroundColor: "white" } as const;
// The spec's default for each edge: the platform's distance.
const NO_GESTURE_DISTANCE = { start: -1, end: -1, top: -1, bottom: -1 };
