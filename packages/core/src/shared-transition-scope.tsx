import { createContext } from "solid-js";
import type { JSX } from "@vipierozan99/solid-native-renderer";

/**
 * Where a view with a `sharedTransitionTag` may find its counterpart (docs/transitions.md). Two
 * views match only in the same group; there, in scopes the group pairs. Outside any, views match
 * across the app.
 */
export interface SharedTransitionGroup {
  /** Whether views in scopes `a` and `b` of this group may fly between each other. */
  matches(a: string | undefined, b: string | undefined): boolean;
}

export interface SharedTransitionScope {
  group: SharedTransitionGroup;
  /** The scope within the group: a stack's screen. */
  key?: string;
}

/**
 * The scope of the views below. `@vipierozan99/solid-native-navigation`'s stack gives each screen one, so a
 * view matches only in its own screen and the other screen of the latest push or pop.
 */
export const SharedTransitionScopeContext = createContext<SharedTransitionScope | null>(null);

/** Shared transition tags below match only each other, as Reanimated's `SharedTransitionBoundary`. */
export function SharedTransitionBoundary(props: { children?: JSX.Element }): JSX.Element {
  const scope: SharedTransitionScope = { group: { matches: () => true } };
  return <SharedTransitionScopeContext value={scope}>{props.children}</SharedTransitionScopeContext>;
}
