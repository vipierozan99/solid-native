// The device's environment as signals (docs/styling.md): the window's and screen's size, the
// font scale and the color scheme. A style or memo that reads one updates when it changes, and
// only it: `style={{ padding: windowDimensions().width > 600 ? 24 : 12 }}`.
import { createSignal, type Accessor } from "solid-js";
import Dimensions from "react-native/Libraries/Utilities/Dimensions";
import * as Appearance from "react-native/Libraries/Utilities/Appearance";

export interface DisplayMetrics {
  /** In dp. */
  width: number;
  height: number;
  /** Pixels per dp. */
  scale: number;
  /** The user's font size setting: 1 is the default. */
  fontScale: number;
}

export type ColorSchemeName = "light" | "dark";

interface Environment {
  window: Accessor<DisplayMetrics>;
  screen: Accessor<DisplayMetrics>;
  scheme: Accessor<ColorSchemeName>;
}

let environment: Environment | undefined;

const sameMetrics = (a: DisplayMetrics, b: DisplayMetrics) =>
  a.width === b.width && a.height === b.height && a.scale === b.scale && a.fontScale === b.fontScale;

/** Subscribes on first read: the native events update the signals from then on. */
function track(): Environment {
  if (environment) return environment;
  const [window, setWindow] = createSignal(metrics(Dimensions.get("window")), { equals: sameMetrics });
  const [screen, setScreen] = createSignal(metrics(Dimensions.get("screen")), { equals: sameMetrics });
  const [scheme, setScheme] = createSignal<ColorSchemeName>(Appearance.getColorScheme() ?? "light");
  Dimensions.addEventListener("change", (next) => {
    setWindow(metrics(next.window));
    setScreen(metrics(next.screen));
  });
  Appearance.addChangeListener((next) => setScheme(next.colorScheme ?? "light"));
  return (environment = { window, screen, scheme });
}

function metrics(value: DisplayMetrics): DisplayMetrics {
  return { width: value.width, height: value.height, scale: value.scale, fontScale: value.fontScale };
}

/** The window's size, scale and font scale: what the app draws in. Tracked. */
export function windowDimensions(): DisplayMetrics {
  return track().window();
}

/** The whole screen's, system bars included. Tracked. */
export function screenDimensions(): DisplayMetrics {
  return track().screen();
}

/** The user's font size setting (1 is the default). Tracked. */
export function fontScale(): number {
  return track().window().fontScale;
}

/** `"light"` or `"dark"`: the system's, or the app's override (`Appearance.setColorScheme`). Tracked. */
export function colorScheme(): ColorSchemeName {
  return track().scheme();
}

/** RN's name for `windowDimensions`. A call, not a hook: it reads a signal, so whatever reads it updates. */
export const useWindowDimensions = windowDimensions;
/** RN's name for `colorScheme`. */
export const useColorScheme = colorScheme;
