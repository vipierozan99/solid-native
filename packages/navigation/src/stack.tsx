import { createContext, createRenderEffect, createSignal, For, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import { nativeComponent, SharedTransitionScopeContext, type SharedTransitionGroup, type Style } from "@solid-native/core";
import { addIdleCheck, type JSX, type NativeSyntheticEvent } from "@solid-native/renderer";
import { TabReselectContext } from "./contexts";
import { LinkContext, matchPath, useLinks, type Link, type LinkingConfig } from "./linking";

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

/** Each route's params, by name: `{ home: undefined; profile: { id: string } }`. */
export type Routes = Record<string, object | undefined>;

export type Presentation = "push" | "modal" | "transparentModal" | "containedModal" | "containedTransparentModal" | "fullScreenModal" | "formSheet" | "pageSheet";
export type StackAnimation = "default" | "flip" | "simple_push" | "none" | "fade" | "fade_from_bottom" | "slide_from_right" | "slide_from_left" | "slide_from_bottom" | "ios_from_right" | "ios_from_left";

/** A screen's look and behavior. Names follow React Navigation's native stack where they overlap. */
export interface ScreenOptions {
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
}

export interface ScreenProps<P> {
  params: P;
}

export interface ScreenDefinition<P> {
  component: (props: ScreenProps<P>) => JSX.Element;
  options?: ScreenOptions | ((params: P) => ScreenOptions);
}

type RouteArgs<R extends Routes, K extends keyof R> = undefined extends R[K] ? [name: K, params?: R[K]] : [name: K, params: R[K]];

export interface Navigation<R extends Routes = Routes> {
  push<K extends keyof R & string>(...args: RouteArgs<R, K>): void;
  /** Pops `count` screens (default 1), never the first. */
  pop(count?: number): void;
  popToTop(): void;
  /** Replaces this stack's top screen. */
  replace<K extends keyof R & string>(...args: RouteArgs<R, K>): void;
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
  params: unknown;
  options: Accessor<ScreenOptions>;
  setOptions: (options: ScreenOptions) => void;
  /** What's left of a link that led here, for the navigators inside the screen. */
  link: Accessor<Link | null>;
  setLink: (link: Link | null) => void;
  /** Opened by the URL the app started with: shown without animating, until it has appeared. */
  instant: Accessor<boolean>;
  setInstant: (instant: boolean) => void;
}

const NavigationContext = createContext<{ nav: Navigation; entry?: Entry } | null>(null);

/** The enclosing stack's navigation, from inside a screen (or anything a screen renders). */
export function useNavigation<R extends Routes = Routes>(): Navigation<R> {
  const context = useContext(NavigationContext);
  if (!context) throw new Error("useNavigation must be called inside a <Stack> screen.");
  return context.nav as unknown as Navigation<R>;
}

export interface StackProps<R extends Routes> {
  screens: { [K in keyof R]: ScreenDefinition<R[K]> };
  /**
   * The first screen: its name, or its name and params. Or several, bottom first, for a stack
   * that opens deep (a link to a detail, with its list under it for Back).
   */
  initial: InitialRoute<R> | InitialRoute<R>[];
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

type InitialRoute<R extends Routes> = (keyof R & string) | { name: keyof R & string; params?: unknown };

let nextKey = 0;

export function Stack<R extends Routes>(props: StackProps<R>): JSX.Element {
  const screens = props.screens as Record<string, ScreenDefinition<unknown>>;
  const entry = (name: string, params: unknown): Entry => {
    const definition = screens[name];
    if (!definition) throw new Error(`<Stack>: no screen named "${name}".`);
    const [own, setOwn] = createSignal<ScreenOptions>({});
    const [link, setLink] = createSignal<Link | null>(null, { ownedWrite: true });
    const [instant, setInstant] = createSignal(false, { ownedWrite: true });
    const fixed = typeof definition.options === "function" ? definition.options(params) : definition.options;
    return {
      key: `${name}-${++nextKey}`,
      name,
      params,
      options: () => ({ ...props.screenOptions, ...fixed, ...own() }),
      setOptions: (options) => setOwn((prev) => ({ ...prev, ...options })),
      link,
      setLink,
      instant,
      setInstant,
    };
  };
  const initial = (Array.isArray(props.initial) ? props.initial : [props.initial]).map((r) => (typeof r === "string" ? { name: r, params: undefined } : r));
  if (initial.length === 0) throw new Error("<Stack>: `initial` needs a screen.");
  // Written by a link's effect too (deep links), hence ownedWrite.
  const [entries, setList] = createSignal<Entry[]>(initial.map((r) => entry(r.name, r.params)), { ownedWrite: true });
  // The latest push or pop, by screen key: a shared transition tag matches only in one screen or
  // between these two (SharedTransitionScopeContext), not in a screen further down.
  let transition: { from: string; to: string } | undefined;
  // The screen a push or pop brought to the top, until native says it appeared (its transition
  // ended): the end-to-end tests' idle() waits for it.
  let appearing: string | undefined;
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
  const navFor = (self?: Entry): Navigation => ({
    push: (name: string, params?: unknown) => setEntries((list) => [...list, entry(name, params)]),
    pop,
    popToTop: () => setEntries((list) => list.slice(0, 1)),
    replace: (name: string, params?: unknown) => setEntries((list) => [...list.slice(0, -1), entry(name, params)]),
    setOptions: (options) => (self ?? entries().at(-1)!).setOptions(options),
    canGoBack: () => entries().length > 1,
    isFocused: () => !self || entries().at(-1) === self,
    routes: () => entries().map(({ key, name, params }) => ({ key, name, params })),
  });

  // The tab this stack is in was tapped again: back to the first screen.
  useContext(TabReselectContext)?.(() => setEntries((list) => list.slice(0, 1)));

  // Deep links: go back to the linked screen if it's in the stack, else push it; the rest of the
  // path goes to the navigators inside it.
  const links = useLinks(props.linking as LinkingConfig | undefined);
  createRenderEffect(links, (link) => {
    if (!link || !props.linking) return;
    const match = matchPath(link.path, props.linking.screens as Record<string, never>);
    if (!match) {
      if (typeof __DEV__ !== "undefined" && __DEV__) console.warn(`<Stack>: no screen's path matches the link "${link.path}".`);
      return;
    }
    const list = untrack(entries);
    const index = list.findIndex((e) => e.name === match.name && sameParams(e.params, match.params));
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

  if (props.handleBack !== false) {
    // The latest listener runs first: a stack inside a screen of this one gets Back before it.
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (entries().length < 2) return false;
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
                e.setInstant(false);
              }}
              // react-native-screens always passes these to a native stack's screens.
              onTransitionProgress={noop}
              onGestureCancel={noop}
            >
              <ScreenContentWrapper style={[CONTENT, options().contentStyle]}>
                <NavigationContext value={{ nav: navFor(e), entry: e }}>
                  <LinkContext value={e.link}>
                    <TabReselectContext value={null}>
                      <SharedTransitionScopeContext value={{ group, key: e.key }}>
                        <Component params={e.params} />
                      </SharedTransitionScopeContext>
                    </TabReselectContext>
                  </LinkContext>
                </NavigationContext>
              </ScreenContentWrapper>
              <HeaderConfig {...headerConfig(options())} />
            </Screen>
          );
        }}
      </For>
    </ScreenStack>
  );
}

function headerConfig(o: ScreenOptions): Record<string, unknown> {
  const title = o.headerTitleStyle;
  return {
    title: o.title ?? "",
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

declare const __DEV__: boolean | undefined;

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
const ABSOLUTE_FILL = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;
const CONTENT = { flex: 1, backgroundColor: "white" } as const;
// The spec's default for each edge: the platform's distance.
const NO_GESTURE_DISTANCE = { start: -1, end: -1, top: -1, bottom: -1 };
