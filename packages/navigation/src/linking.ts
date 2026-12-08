import { createContext, createSignal, onCleanup, useContext, type Accessor } from "solid-js";
import { Linking } from "@vipierozan99/solid-native-core";

/**
 * Deep links (docs/navigation.md, "Deep links"): a navigator with a `linking` config turns a URL
 * into its routes. The outermost one (with `prefixes`) listens to the app's URLs; a navigator
 * inside one of its screens gets the rest of the path, so `myapp://inbox/message/3` can select
 * the inbox tab and push message 3 on the stack inside it.
 */

/** How a route appears in a path: `"message/:id"`, or with `parse` to turn params from strings. */
export type RoutePath = string | { path: string; parse?: Record<string, (value: string) => unknown> };

export interface LinkingConfig<R extends Record<string, unknown> = Record<string, unknown>> {
  /**
   * The URL beginnings that belong to the app (`"myapp://"`, `"https://example.com/"`). Only the
   * outermost navigator gives them; one inside a screen takes the rest of its parent's path.
   */
  prefixes?: string[];
  /** Each route's path pattern. A route without one can't be linked to. */
  screens: { [K in keyof R]?: RoutePath };
  /** The URL the app was opened with. Default: React Native's `Linking.getInitialURL()`. */
  getInitialURL?: () => Promise<string | null | undefined> | string | null | undefined;
  /** Calls `listener` with each URL the app is sent while it runs; returns an unsubscribe. Default: `Linking`'s `url` event. */
  subscribe?: (listener: (url: string) => void) => () => void;
}

/** A path for a navigator to follow: `seq` grows with each link, so the same path twice still counts. */
export interface Link {
  path: string;
  seq: number;
  /** It's the URL the app was opened with: navigators show it without animating. */
  initial: boolean;
}

/** The link a navigator's screen hands down to the navigators inside it. */
export const LinkContext = createContext<Accessor<Link | null> | null>(null);

/** A route a path matched, and what's left of the path for the navigators inside it. */
export interface LinkMatch {
  name: string;
  params: Record<string, unknown> | undefined;
  rest: string;
}

/** Splits a path into its segments, dropping a query and a fragment. */
function segments(path: string): string[] {
  return path.replace(/[?#].*$/, "").split("/").filter((s) => s.length > 0);
}

/**
 * Matches `path` against each route's pattern; the longest pattern that matches the path's start
 * wins (an exact empty pattern only matches an empty path). Query parameters become params too.
 */
export function matchPath(path: string, screens: Record<string, RoutePath | undefined>): LinkMatch | null {
  const parts = segments(path);
  const query = parseQuery(path);
  let best: LinkMatch | null = null;
  let bestLength = -1;
  for (const name in screens) {
    const route = screens[name];
    if (route === undefined) continue;
    const pattern = typeof route === "string" ? route : route.path;
    const parse = typeof route === "string" ? undefined : route.parse;
    const wanted = segments(pattern);
    if (wanted.length > parts.length || wanted.length <= bestLength) continue;
    // An empty pattern is the navigator's home: it matches only an empty path.
    if (wanted.length === 0 && parts.length > 0) continue;
    const params: Record<string, unknown> = {};
    let ok = true;
    for (let i = 0; i < wanted.length; i++) {
      const w = wanted[i]!;
      const part = decodeURIComponent(parts[i]!);
      if (w.startsWith(":")) {
        const key = w.slice(1);
        params[key] = parse?.[key] ? parse[key]!(part) : part;
      } else if (w !== part) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const key in query) params[key] ??= parse?.[key] ? parse[key]!(query[key]!) : query[key];
    best = { name, params: Object.keys(params).length > 0 ? params : undefined, rest: parts.slice(wanted.length).join("/") };
    bestLength = wanted.length;
  }
  return best;
}

function parseQuery(path: string): Record<string, string> {
  const at = path.indexOf("?");
  if (at < 0) return {};
  const out: Record<string, string> = {};
  for (const pair of path.slice(at + 1).replace(/#.*$/, "").split("&")) {
    if (!pair) continue;
    const [key, value = ""] = pair.split("=");
    out[decodeURIComponent(key!)] = decodeURIComponent(value.replace(/\+/g, " "));
  }
  return out;
}

/** The path of `url` after the first prefix it starts with, or null when none does. */
export function stripPrefix(url: string, prefixes: string[]): string | null {
  for (const prefix of prefixes) {
    if (url.startsWith(prefix)) return url.slice(prefix.length).replace(/^\/+/, "");
  }
  return null;
}

let nextSeq = 0;

/**
 * The links a navigator with `config` follows: the app's URLs when it has prefixes, else the
 * rest of its parent screen's link. Null when it has no config or nothing has come yet.
 */
export function useLinks(config: LinkingConfig | undefined): Accessor<Link | null> {
  const parent = useContext(LinkContext);
  if (!config) return () => null;
  if (!config.prefixes) return parent ?? (() => null);
  const prefixes = config.prefixes;
  // Set while the navigator is created, for an initial URL given synchronously.
  const [link, setLink] = createSignal<Link | null>(null, { ownedWrite: true });
  const take = (url: string | null | undefined, initial: boolean) => {
    if (!url) return;
    const path = stripPrefix(url, prefixes);
    if (path !== null) setLink({ path, seq: ++nextSeq, initial });
  };
  const initial = (config.getInitialURL ?? (() => Linking.getInitialURL()))();
  let disposed = false;
  onCleanup(() => (disposed = true));
  if (initial && typeof (initial as Promise<unknown>).then === "function") {
    void (initial as Promise<string | null | undefined>).then((url) => !disposed && take(url, true));
  } else {
    take(initial as string | null | undefined, true);
  }
  const unsubscribe = config.subscribe
    ? config.subscribe((url) => take(url, false))
    : (() => {
        const subscription = Linking.addEventListener("url", ({ url }: { url: string }) => take(url, false));
        return () => subscription.remove();
      })();
  onCleanup(unsubscribe);
  return link;
}
