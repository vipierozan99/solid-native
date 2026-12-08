import { flush } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import { createElement, effect, processColor, registerViewProps, type HostNode, type JSX } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { applyProps, type ViewProps } from "./index";

export interface RefreshControlProps extends ViewProps {
  /** Whether it shows as refreshing. Set it true in `onRefresh` and false when done. */
  refreshing: boolean;
  /** The user pulled to refresh. */
  onRefresh?: () => void;
  /** Android: whether pulling refreshes. Default true. */
  enabled?: boolean;
  /** Android: the spinner's colors, cycled. */
  colors?: readonly string[];
  /** Android: the circle behind the spinner. */
  progressBackgroundColor?: string;
  /** Android: `default` or `large`. */
  size?: "default" | "large";
  /** Where the spinner rests, from the top, in dp. */
  progressViewOffset?: number;
  /** iOS: the spinner's color. */
  tintColor?: string;
  /** iOS: text under the spinner, and its color. */
  title?: string;
  titleColor?: string;
}

registerViewProps("AndroidSwipeRefreshLayout", {
  colors: ["progressBackgroundColor"],
  // An array of colors, which the renderer's color keys don't cover.
  process: (key, value) => (key === "colors" && Array.isArray(value) ? value.map((c) => processColor(c as string)) : value),
});
registerViewProps("PullToRefreshView", { colors: ["tintColor", "titleColor"] });

/**
 * RN's `RefreshControl`, for `ScrollView`'s `refreshControl` prop (and `List`'s): pull down to
 * refresh. On Android it's a layout around the scroll view (`AndroidSwipeRefreshLayout`), on
 * iOS a child of it (`PullToRefreshView`); `ScrollView` puts it in place.
 *
 * Controlled like RN's: native shows the spinner when the user pulls, and if `refreshing`
 * doesn't become true, it's set back.
 */
export function RefreshControl(props: RefreshControlProps): JSX.Element {
  const node = createElement(Platform.OS === "android" ? "AndroidSwipeRefreshLayout" : "PullToRefreshView");
  // What native shows: true after a pull, until `refreshing` is written back.
  let nativeRefreshing = false;
  effect(
    () => props.refreshing,
    (refreshing) => {
      nativeRefreshing = refreshing;
    },
  );
  applyProps(
    node,
    forward(props, OWN, {
      get refreshing() {
        return props.refreshing;
      },
      onRefresh: () => {
        nativeRefreshing = true;
        props.onRefresh?.();
        // Apply the handler's writes: if `refreshing` didn't follow, native goes back to it.
        flush();
        if (props.refreshing !== nativeRefreshing) {
          nativeRefreshing = props.refreshing;
          node.dispatchCommand("setNativeRefreshing", [props.refreshing]);
        }
      },
    }) as ViewProps,
  );
  return node as HostNode;
}

const OWN = new Set(["refreshing", "onRefresh", "children"]);
