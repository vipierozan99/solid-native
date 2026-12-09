import {
  createContext,
  createEffect,
  createRenderEffect,
  createSignal,
  For,
  onCleanup,
  Show,
  untrack,
  useContext,
  type Accessor,
} from "solid-js";
import BackHandler from "react-native/Libraries/Utilities/BackHandler";
import {
  Pressable,
  safeAreaInsets,
  ScrollView,
  Text,
  View,
  type Style,
} from "@vipierozan99/solid-native-core";
import {
  createUIMemo,
  createUIValue,
  toJS,
  withSpring,
  type SpringConfig,
} from "@vipierozan99/solid-native-animated";
import { createPanGesture, GestureDetector } from "@vipierozan99/solid-native-gestures";
import type { JSX, NativeSyntheticEvent } from "@vipierozan99/solid-native-renderer";
import {
  LinkContext,
  matchPath,
  useLinks,
  type Link,
  type LinkingConfig,
} from "./linking";
import { FocusContext, navigatorContext } from "./contexts";
import { Freeze } from "./freeze";
import { createSlot, restorable, routeState, StateSlotContext, useStateSlot, type NavigationState, type StateSlot } from "./state";

/**
 * A drawer navigator, as React Navigation's: a panel that slides in from the side over (or
 * pushing) the screens, opened by a swipe from the edge or `useDrawer().open()`. In JS on
 * @vipierozan99/solid-native-gestures and @vipierozan99/solid-native-animated: the panel follows the finger and springs
 * on the UI thread. Android has a native drawer (`DrawerLayoutAndroid`), iOS doesn't; this one
 * works the same on both (docs/navigation.md, "Drawer").
 */

/** Each drawer screen's params, by name: `{ inbox: undefined; folder: { id: string } }`. */
export type DrawerRoutes = Record<string, object | undefined>;

/** A drawer screen's look. Names follow React Navigation's drawer where they overlap. */
export interface DrawerOptions {
  /**
   * Freezes the screen's content while another is shown (docs/navigation.md, "Hidden
   * screens"). Read when the screen is first shown. Default false.
   */
  freezeOnBlur?: boolean;
  /** The item's label in the default drawer content. */
  title?: string;
  /** The item's color while it's the current screen. Default #2c4f7c. */
  drawerActiveTintColor?: string;
  drawerInactiveTintColor?: string;
  /** The item's background while it's the current screen. */
  drawerActiveBackgroundColor?: string;
  /** The item's `testID`, for tests. */
  drawerItemTestID?: string;
}

export interface DrawerScreenProps<P> {
  /** The screen's params: its `initialParams`, then the last `navigate` or `setParams` (reactive). */
  params: P;
}

export interface DrawerScreenDefinition<P = unknown> {
  component: (props: DrawerScreenProps<P>) => JSX.Element;
  /** Fixed, or from the screen's params (and made again when they change). */
  options?: DrawerOptions | ((params: P) => DrawerOptions);
  /** The params the screen has until it's navigated to with others. */
  initialParams?: P;
}

export interface DrawerNavigation<R extends DrawerRoutes = DrawerRoutes> {
  open(): void;
  close(): void;
  toggle(): void;
  /** Whether it's open, or opening (from JS: after the UI thread reports it). */
  isOpen(): boolean;
  /** The current screen's name. */
  selected(): keyof R & string;
  /**
   * Shows a screen (and closes the drawer). With params, they replace the screen's; without,
   * it keeps the ones it has (its `initialParams` the first time, else undefined).
   */
  navigate<K extends keyof R & string>(name: K, params?: R[K]): void;
  /** Merges into the params of the screen it was read in (the current one outside a screen). */
  setParams(params: Partial<NonNullable<R[keyof R]>> & object): void;
  /** The params of the screen it was read in (the current one outside a screen). */
  params(): unknown;
  /** Merges into the options of the screen it was read in (the current one outside a screen). */
  setOptions(options: DrawerOptions): void;
  /** Whether the screen it was read in is the current one. */
  isFocused(): boolean;
}

/** What a custom drawer content gets. */
export interface DrawerContentProps {
  navigation: DrawerNavigation;
  /** The screens, in order, with their options. */
  screens: { name: string; options: DrawerOptions }[];
}

export interface DrawerProps<R extends DrawerRoutes> {
  screens: { [K in keyof R]: DrawerScreenDefinition<R[K]> };
  /** The screen shown first. Default: the first. */
  initial?: keyof R & string;
  /** Every screen's defaults; a screen's own options override them. */
  screenOptions?: DrawerOptions;
  /** The drawer's contents. Default: a list of the screens. */
  drawerContent?: (props: DrawerContentProps) => JSX.Element;
  /** Which side it comes from. Default `left`. */
  drawerPosition?: "left" | "right";
  /** `front`: over the screens (default); `slide`: pushing them aside; `permanent`: always shown, beside them. */
  drawerType?: "front" | "slide" | "permanent";
  /** The drawer's style: its `width` (default: the screen's less 56 dp, at most 320), background. */
  drawerStyle?: Style & { width?: number };
  /** The color laid over the screens while it's open. Default black at 50 %. */
  overlayColor?: string;
  /** The overlay's opacity when open. Default 0.5. */
  overlayOpacity?: number;
  /** Swiping opens and closes it. Default true. */
  swipeEnabled?: boolean;
  /** How far from the edge a swipe can start to open it, dp. Default 32. */
  swipeEdgeWidth?: number;
  animationConfig?: SpringConfig;
  /** Android's Back closes it while it's open (default true). */
  handleBack?: boolean;
  /** Mounts a screen when it's first shown, not up front (default true). */
  lazy?: boolean;
  /** Deep links: each screen's path. */
  linking?: LinkingConfig<R>;
  onOpenChange?: (open: boolean) => void;
  style?: Style;
  testID?: string;
}

const DrawerContext = createContext<{
  nav: DrawerNavigation;
  screen?: string;
} | null>(null);

/** The enclosing drawer's navigation, from inside one of its screens or its content. */
export function useDrawer<
  R extends DrawerRoutes = DrawerRoutes,
>(): DrawerNavigation<R> {
  return navigatorContext(DrawerContext, "useDrawer", "a <Drawer>").nav as unknown as DrawerNavigation<R>;
}

interface DrawerScreen {
  name: string;
  params: Accessor<unknown>;
  setParams: (params: unknown) => void;
  options: Accessor<DrawerOptions>;
  setOptions: (options: DrawerOptions) => void;
  link: Accessor<Link | null>;
  setLink: (link: Link | null) => void;
  /** Where a navigator in its screen saves its state (state.tsx), and that state. */
  child: { slot: StateSlot; state: Accessor<NavigationState | undefined> };
}

const SPRING: SpringConfig = {
  damping: 40,
  stiffness: 400,
  mass: 0.6,
  overshootClamping: true,
};

export function Drawer<R extends DrawerRoutes>(
  props: DrawerProps<R>,
): JSX.Element {
  // Read once, at creation: untracked, so reactive props (a spread's) don't warn about it.
  const definitions = untrack(() => props.screens) as Record<
    string,
    DrawerScreenDefinition<any>
  >;
  const names = Object.keys(definitions);
  if (names.length === 0)
    throw new Error("<Drawer>: `screens` needs a screen.");
  const first = untrack(() => props.initial) ?? names[0]!;
  if (!definitions[first])
    throw new Error(`<Drawer>: no screen named "${first}".`);

  // A NavigationContainer's saved state, if it fits these screens: the selected one, and the
  // opened ones' params and contents.
  const slot = useStateSlot();
  const restored = restorable(slot, "drawer", definitions);
  const savedRoute = (name: string) => restored?.routes.find((r) => r.name === name);
  const start = restored?.selected ?? first;

  const screens: DrawerScreen[] = names.map((name) => {
    const [own, setOwn] = createSignal<DrawerOptions>({}, { ownedWrite: true });
    const [link, setLink] = createSignal<Link | null>(null, {
      ownedWrite: true,
    });
    const saved = savedRoute(name);
    const [params, setParams] = createSignal<unknown>(
      saved && "params" in saved ? saved.params : definitions[name]!.initialParams,
      { ownedWrite: true },
    );
    return {
      name,
      params,
      setParams: (next) => setParams(() => next),
      options: () => {
        const fixed = definitions[name]!.options;
        return {
          ...props.screenOptions,
          ...(typeof fixed === "function" ? fixed(params()) : fixed),
          ...own(),
        };
      },
      setOptions: (options) => setOwn((prev) => ({ ...prev, ...options })),
      link,
      setLink,
      child: createSlot(saved?.state),
    };
  });
  const byName = new Map(screens.map((s) => [s.name, s]));
  const [selected, setSelected] = createSignal(start, { ownedWrite: true });
  const [visited, setVisited] = createSignal(
    new Set([start, ...(restored?.routes.map((r) => r.name) ?? [])]),
    { ownedWrite: true },
  );
  slot?.report(() => ({
    type: "drawer",
    selected: selected(),
    routes: screens
      .filter((s) => visited().has(s.name))
      .map((s) => routeState(s.name, s.params(), s.child.state())),
  }));

  // Fixed when it's made: read by the worklets.
  const right = untrack(() => props.drawerPosition === "right");
  const type = untrack(() => props.drawerType ?? "front");
  const permanent = type === "permanent";
  const spring = untrack(() => ({ ...SPRING, ...props.animationConfig }));
  const sign = right ? -1 : 1;

  const [layoutWidth, setLayoutWidth] = createSignal(0);
  const width = () =>
    props.drawerStyle?.width ??
    Math.min(320, Math.max(0, (layoutWidth() || 360) - 56));
  // The drawer's width on the UI thread, and how open it is: 0 closed, 1 open.
  const panel = createUIValue(untrack(width));
  createEffect(width, (w) => panel.set(w));
  const progress = createUIValue(0);
  const target = createUIValue(0);
  const from = createUIValue(0);
  const settled = toJS(target, 0);
  const isOpen = () => (settled() ?? 0) === 1;
  let last = false;
  createEffect(isOpen, (open) => {
    if (open === last) return;
    last = open;
    props.onOpenChange?.(open);
  });

  const moveTo = (to: number, velocity: number) => {
    "worklet";
    target.set(to);
    progress.set(withSpring(to, { ...spring, velocity }));
  };
  // From JS: UI values can be set from JS, not read.
  const setOpen = (open: boolean) => {
    if (permanent) return;
    target.set(open ? 1 : 0);
    progress.set(withSpring(open ? 1 : 0, spring));
  };

  const pan = createPanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    get enabled() {
      return !permanent && props.swipeEnabled !== false;
    },
    // Closed, a swipe opens it only from the edge; open, from anywhere.
    get hitSlop() {
      if (isOpen()) return undefined;
      const edge = props.swipeEdgeWidth ?? 32;
      return right ? { right: 0, width: edge } : { left: 0, width: edge };
    },
    onActivate: () => {
      "worklet";
      from.set(progress());
      progress.set(progress());
    },
    onUpdate: (event) => {
      "worklet";
      const w = panel();
      if (w <= 0) return;
      progress.set(
        Math.max(0, Math.min(1, from() + (sign * event.translationX) / w)),
      );
    },
    onDeactivate: (event) => {
      "worklet";
      const w = panel();
      const velocity = (sign * event.velocityX) / Math.max(1, w);
      // Where it's heading: 150 ms more at the release velocity.
      const projected = progress() + velocity * 0.15;
      moveTo(projected > 0.5 ? 1 : 0, velocity);
    },
  });

  const show = (name: string, ...params: [unknown?]) => {
    const screen = byName.get(name);
    if (!screen) throw new Error(`<Drawer>: no screen named "${name}".`);
    if (params[0] !== undefined) screen.setParams(params[0]);
    setSelected(name);
    if (!untrack(visited).has(name)) setVisited((v) => new Set([...v, name]));
  };
  const outerFocus = useContext(FocusContext);
  const focused = (screen: DrawerScreen) => outerFocus() && selected() === screen.name;
  const navFor = (screen?: DrawerScreen): DrawerNavigation => ({
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!untrack(isOpen)),
    isOpen,
    selected: () => selected(),
    navigate: (name: string, ...params: [unknown?]) => {
      show(name, ...params);
      setOpen(false);
    },
    setOptions: (options) =>
      (screen ?? byName.get(untrack(selected))!).setOptions(options),
    setParams: (params) => {
      const target = screen ?? byName.get(untrack(selected))!;
      target.setParams({ ...(untrack(target.params) as object), ...params });
    },
    params: () => (screen ?? byName.get(selected())!).params(),
    isFocused: () => (screen ? focused(screen) : outerFocus()),
  });
  const nav = navFor();

  const links = useLinks(props.linking as LinkingConfig | undefined);
  createRenderEffect(links, (link) => {
    if (!link || !props.linking) return;
    const match = matchPath(
      link.path,
      props.linking.screens as Record<string, never>,
    );
    if (!match) return;
    byName
      .get(match.name)!
      .setLink({ path: match.rest, seq: link.seq, initial: link.initial });
    show(match.name, match.params);
  });

  if (!permanent) {
    // handleBack is read at each press, so it can change.
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (props.handleBack === false || !isOpen()) return false;
        setOpen(false);
        return true;
      },
    );
    onCleanup(() => subscription.remove());
  }

  // The drawer slides from off screen; with `slide`, the screens move with it.
  const drawerX = createUIMemo(() => sign * (progress() - 1) * panel());
  const screensX = createUIMemo(() =>
    type === "slide" ? sign * progress() * panel() : 0,
  );
  const dim = untrack(() => props.overlayOpacity ?? 0.5);
  const overlayOpacity = createUIMemo(() => progress() * dim);

  const content = (
    <DrawerContext value={{ nav }}>
      {props.drawerContent ? (
        props.drawerContent({
          navigation: nav,
          screens: screens.map((s) => ({
            name: s.name,
            get options() {
              return s.options();
            },
          })),
        })
      ) : (
        <DefaultContent
          screens={screens}
          selected={selected}
          navigate={nav.navigate}
        />
      )}
    </DrawerContext>
  );
  // As React Navigation's: a screen reader skips the closed drawer, and the screens behind the
  // open one (a modal panel). Not a permanent drawer, which is always both.
  const hidden = (when: boolean) => (!permanent && when ? "no-hide-descendants" : "auto");
  const drawer = (
    <View
      testID={props.testID && `${props.testID}-drawer`}
      importantForAccessibility={hidden(!isOpen())}
      accessibilityElementsHidden={!permanent && !isOpen()}
      style={[
        { width: width(), backgroundColor: "white" },
        permanent
          ? null
          : {
              position: "absolute",
              top: 0,
              bottom: 0,
              [right ? "right" : "left"]: 0,
              elevation: 16,
              transform: [{ translateX: drawerX }],
            },
        props.drawerStyle,
      ]}
    >
      {content}
    </View>
  );
  const pages = (
    <View
      importantForAccessibility={hidden(isOpen())}
      accessibilityElementsHidden={!permanent && isOpen()}
      style={[
        { flex: 1 },
        permanent ? null : { transform: [{ translateX: screensX }] },
      ]}
    >
      <For each={screens}>
        {(screen) => {
          const Component = definitions[screen.name]!.component;
          return (
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                display: selected() === screen.name ? "flex" : "none",
              }}
            >
              <Show when={props.lazy === false || visited().has(screen.name)}>
                <DrawerContext
                  value={{ nav: navFor(screen), screen: screen.name }}
                >
                  <FocusContext value={() => focused(screen)}>
                  <LinkContext value={screen.link}>
                    <StateSlotContext value={screen.child.slot}>
                      {untrack(() => screen.options().freezeOnBlur) ? (
                        <Freeze frozen={() => selected() !== screen.name}>
                          <Component params={screen.params()} />
                        </Freeze>
                      ) : (
                        <Component params={screen.params()} />
                      )}
                    </StateSlotContext>
                  </LinkContext>
                  </FocusContext>
                </DrawerContext>
              </Show>
            </View>
          );
        }}
      </For>
    </View>
  );

  if (permanent) {
    return (
      <View
        testID={props.testID}
        style={[
          { flex: 1, flexDirection: right ? "row-reverse" : "row" },
          props.style,
        ]}
      >
        {drawer}
        {pages}
      </View>
    );
  }
  return (
    <GestureDetector gesture={pan}>
      <View
        testID={props.testID}
        style={[{ flex: 1, overflow: "hidden" }, props.style]}
        onLayout={(event: NativeSyntheticEvent) =>
          setLayoutWidth(
            (event.nativeEvent as unknown as { layout: { width: number } })
              .layout.width,
          )
        }
      >
        {pages}
        <Pressable
          testID={props.testID && `${props.testID}-overlay`}
          onPress={() => setOpen(false)}
          pointerEvents={isOpen() ? "auto" : "none"}
          accessible={false}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: props.overlayColor ?? "black",
              opacity: overlayOpacity,
            }}
          />
        </Pressable>
        {drawer}
      </View>
    </GestureDetector>
  );
}

/** The screens as a list, the current one highlighted, below the status bar. */
function DefaultContent(props: {
  screens: DrawerScreen[];
  selected: Accessor<string>;
  navigate: (name: string) => void;
}): JSX.Element {
  const insets = safeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: insets().top + 8,
        paddingHorizontal: 12,
        gap: 4,
      }}
    >
      <For each={props.screens}>
        {(screen) => {
          const o = screen.options;
          const active = () => props.selected() === screen.name;
          const tint = () =>
            active()
              ? (o().drawerActiveTintColor ?? "#2c4f7c")
              : (o().drawerInactiveTintColor ?? "#333");
          return (
            <Pressable
              testID={o().drawerItemTestID ?? `drawer-item-${screen.name}`}
              role="button"
              accessibilityState={{ selected: active() }}
              onPress={() => props.navigate(screen.name)}
              style={({ pressed }) => ({
                paddingHorizontal: 16,
                paddingVertical: 14,
                borderRadius: 24,
                backgroundColor: active()
                  ? (o().drawerActiveBackgroundColor ?? "#2c4f7c22")
                  : pressed
                    ? "#0000000d"
                    : "transparent",
              })}
            >
              <Text style={{ color: tint(), fontSize: 15, fontWeight: "600" }}>
                {o().title ?? screen.name}
              </Text>
            </Pressable>
          );
        }}
      </For>
    </ScrollView>
  );
}
