import Platform from "react-native/Libraries/Utilities/Platform";
import { createElement, registerViewProps, type JSX } from "@vipierozan99/solid-native-renderer";
import { forward } from "./forward";
import { applyProps, View, type Style, type ViewProps } from "./index";

export interface ActivityIndicatorProps extends ViewProps {
  /** Whether it spins. Default true. */
  animating?: boolean;
  /** The spinner's color. Default: the platform's (gray on iOS, the theme's accent on Android). */
  color?: string;
  /** iOS: hidden while not animating. Default true. */
  hidesWhenStopped?: boolean;
  /** `small` (20), `large` (36), or a size in dp. Default `small`. */
  size?: "small" | "large" | number;
}

registerViewProps("AndroidProgressBar", { colors: ["color"] });
registerViewProps("ActivityIndicatorView", { colors: ["color"] });

/**
 * RN's `ActivityIndicator`: the platform's spinner (Android's indeterminate `ProgressBar`,
 * iOS's `UIActivityIndicatorView`), centered in a view that takes `style`.
 */
export function ActivityIndicator(props: ActivityIndicatorProps): JSX.Element {
  const size = () => props.size ?? "small";
  const spinner = createElement(Platform.OS === "android" ? "AndroidProgressBar" : "ActivityIndicatorView");
  applyProps(spinner, {
    get animating() {
      return props.animating ?? true;
    },
    get color() {
      return props.color ?? (Platform.OS === "ios" ? "#999999" : undefined);
    },
    get hidesWhenStopped() {
      return props.hidesWhenStopped ?? true;
    },
    get size() {
      const s = size();
      return typeof s === "string" ? s : undefined;
    },
    get style(): Style {
      const s = size();
      const dp = s === "small" ? 20 : s === "large" ? 36 : s;
      return { width: dp, height: dp };
    },
    ...(Platform.OS === "android" ? { styleAttr: "Normal", indeterminate: true } : {}),
  });
  return View(
    forward(props, OWN, {
      get style(): Style {
        return [CONTAINER, props.style];
      },
      children: spinner,
    }) as ViewProps,
  );
}

const OWN = new Set(["animating", "color", "hidesWhenStopped", "size", "style", "children"]);
const CONTAINER = { alignItems: "center", justifyContent: "center" } as const;
