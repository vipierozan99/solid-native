import { createContext, createEffect, createMemo, createSignal, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";

/**
 * Navigation state as JSON (docs/navigation.md, "Saving the state"): which screens are open, in
 * every navigator, nested ones under the route they're in. What `NavigationContainer` reports
 * and restores.
 */
export type NavigationState =
  | { type: "stack"; routes: RouteState[] }
  /** The selected tab, and the tabs opened so far (their content's state). */
  | { type: "tabs"; selected: string; routes: RouteState[] }
  /** The selected screen, and the screens opened so far, with their params. */
  | { type: "drawer"; selected: string; routes: RouteState[] };

export interface RouteState {
  name: string;
  /** Saved as they are: params must survive JSON for the state to. */
  params?: unknown;
  /** The state of the navigator inside this route's screen, if it has one. */
  state?: NavigationState;
}

/**
 * A place in the tree a navigator fills: the container's root, or a route's screen. The
 * navigator restores from `initial` and reports its state with `report`; when it goes, its last
 * state is the next one's `initial`.
 */
export interface StateSlot {
  initial: NavigationState | undefined;
  report(state: Accessor<NavigationState>): void;
}

/** The slot a navigator made here fills. Null outside a `NavigationContainer`: nothing is saved. */
export const StateSlotContext = createContext<StateSlot | null>(null);

/** The slot a navigator fills: null outside a container. */
export function useStateSlot(): StateSlot | null {
  return useContext(StateSlotContext);
}

/**
 * A slot for what a route's screen holds, restoring from `initial`, and its state: the
 * navigator's inside it, while there is one.
 */
export function createSlot(initial: NavigationState | undefined): { slot: StateSlot; state: Accessor<NavigationState | undefined> } {
  const [source, setSource] = createSignal<Accessor<NavigationState> | undefined>(undefined, { ownedWrite: true });
  // The navigator here now, and what the last one left: a navigator made again here (a prop
  // it reads once changed, so the app remade it) restores where the last one was, whether it's
  // made before that one goes or after.
  let live: Accessor<NavigationState> | undefined;
  let left = initial;
  const slot: StateSlot = {
    get initial() {
      return live ? untrack(live) : left;
    },
    report(state) {
      live = state;
      setSource(() => state);
      onCleanup(() => {
        if (live === state) {
          left = untrack(state);
          live = undefined;
        }
        setSource((current) => (current === state ? undefined : current));
      });
    },
  };
  return {
    slot,
    state: () => source()?.(),
  };
}

/** A route's state for the tree: its name and params, and its screen's navigator's state. */
export function routeState(name: string, params: unknown, inner: NavigationState | undefined): RouteState {
  const route: RouteState = { name };
  if (params !== undefined) route.params = params;
  if (inner) route.state = inner;
  return route;
}

/** The saved state, if it's one a navigator of `type` with these screens can restore. */
export function restorable<T extends NavigationState["type"]>(
  slot: StateSlot | null,
  type: T,
  screens: Record<string, unknown>,
): Extract<NavigationState, { type: T }> | undefined {
  const saved = slot?.initial;
  if (!saved || saved.type !== type || !Array.isArray(saved.routes) || saved.routes.length === 0) return undefined;
  if (!saved.routes.every((route) => route && typeof route.name === "string" && route.name in screens)) return undefined;
  if ("selected" in saved && !(saved.selected in screens)) return undefined;
  return saved as Extract<NavigationState, { type: T }>;
}

export interface NavigationContainerProps {
  /**
   * The state to start from: one `onStateChange` gave, saved. A navigator restores its part when
   * it matches its screens, and starts from its `initial` when it doesn't (the app changed).
   */
  initialState?: NavigationState;
  /** Called with the whole tree each time a navigator in it changes, not for the first state. */
  onStateChange?: (state: NavigationState | undefined) => void;
  children?: JSX.Element;
}

/**
 * Saves and restores which screens are open (docs/navigation.md, "Saving the state"), as React
 * Navigation's `NavigationContainer` does with `initialState` and `onStateChange`. Wrap the
 * app's root navigator in it; navigators in its screens are part of the tree. Deep links are
 * the navigators' own (`linking`): an app opened by a link would usually not restore.
 */
export function NavigationContainer(props: NavigationContainerProps): JSX.Element {
  const root = createSlot(untrack(() => props.initialState));
  // Plain JSON: params that aren't come out as they go in, and only survive if they survive JSON.
  const state = createMemo(() => root.state());
  let first = true;
  createEffect(state, (value) => {
    if (first) {
      first = false;
      return;
    }
    props.onStateChange?.(value);
  });
  return <StateSlotContext value={root.slot}>{props.children}</StateSlotContext>;
}
