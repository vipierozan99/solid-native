import { onCleanup } from "solid-js";
import Platform from "react-native/Libraries/Utilities/Platform";
import StatusBarManagerAndroid from "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerAndroid";
import StatusBarManagerIOS from "react-native/Libraries/Components/StatusBar/NativeStatusBarManagerIOS";
import NativeAppearance from "react-native/Libraries/Utilities/NativeAppearance";
import { effect, type JSX } from "@vipierozan99/solid-native-renderer";

/**
 * `light-content`: white text and icons, for a dark background; `dark-content` the reverse.
 * `auto` follows the color scheme (dark icons in light mode). `default` is the platform's:
 * dark icons on iOS, light ones on Android.
 */
export type StatusBarStyle = "auto" | "default" | "light-content" | "dark-content";
export type StatusBarAnimation = "none" | "fade" | "slide";

export interface StatusBarProps {
  barStyle?: StatusBarStyle;
  hidden?: boolean;
  /** iOS: animate changes to `barStyle` and `hidden`. */
  animated?: boolean;
  /** iOS: how `hidden` animates when `animated`. Default `fade`. */
  showHideTransition?: StatusBarAnimation;
}

interface Resolved {
  barStyle: StatusBarStyle;
  hidden: boolean;
  animated: boolean;
  transition: StatusBarAnimation;
}

// What the imperative calls set: the base the mounted `<StatusBar>`s are merged over.
// `auto` until the app sets one: unlike RN's `default` (light icons on Android), it keeps the
// look a light or dark app theme starts with when the last `<StatusBar>` unmounts.
const defaults: Resolved = { barStyle: "auto", hidden: false, animated: false, transition: "fade" };
// The mounted `<StatusBar>`s, in mount order: a later one wins, field by field.
const stack: StatusBarProps[] = [];
let current: Resolved | null = null;
let scheduled = false;

function merge(): Resolved {
  const merged = { ...defaults };
  for (const entry of stack) {
    if (entry.barStyle != null) merged.barStyle = entry.barStyle;
    if (entry.hidden != null) merged.hidden = entry.hidden;
    if (entry.animated != null) merged.animated = entry.animated;
    if (entry.showHideTransition != null) merged.transition = entry.showHideTransition;
  }
  if (merged.barStyle === "auto") merged.barStyle = NativeAppearance?.getColorScheme() === "dark" ? "light-content" : "dark-content";
  return merged;
}

/** @internal Tests: what `setBarStyle` and `setHidden` set goes, as in a fresh app. */
export function resetStatusBar(): void {
  Object.assign(defaults, { barStyle: "auto", hidden: false, animated: false, transition: "fade" });
  current = null;
  // A send already queued (the last test's StatusBars unmounting) is dropped.
  scheduled = false;
  generation++;
}
let generation = 0;

/** Sends the merged values to native once, after the current task's changes. */
function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  const queued = generation;
  queueMicrotask(() => {
    if (queued !== generation) return;
    scheduled = false;
    const next = merge();
    const old = current;
    current = next;
    if (old?.barStyle !== next.barStyle) setStyle(next.barStyle, next.animated);
    if (old?.hidden !== next.hidden) setHidden(next.hidden, next.animated ? next.transition : "none");
  });
}

function setStyle(style: StatusBarStyle, animated: boolean): void {
  if (Platform.OS === "android") StatusBarManagerAndroid.setStyle(style);
  else if (Platform.OS === "ios") StatusBarManagerIOS.setStyle(style, animated);
}

function setHidden(hidden: boolean, animation: StatusBarAnimation): void {
  if (Platform.OS === "android") StatusBarManagerAndroid.setHidden(hidden);
  else if (Platform.OS === "ios") StatusBarManagerIOS.setHidden(hidden, animation);
}

/**
 * RN's `StatusBar`: renders nothing, and sets the system status bar while mounted. Several can
 * be mounted (a screen's over the app's): the last mounted wins for each prop it sets, and
 * unmounting one goes back to what's under it. Props are reactive.
 *
 * Android draws apps edge to edge (RN 0.76+), so there's no `backgroundColor` or `translucent`:
 * draw behind the bar, and pad with `SafeAreaView` or `StatusBar.currentHeight`.
 */
export function StatusBar(props: StatusBarProps): JSX.Element {
  // Getters onto `props`: the merge reads the current values.
  const entry: StatusBarProps = {
    get barStyle() {
      return props.barStyle;
    },
    get hidden() {
      return props.hidden;
    },
    get animated() {
      return props.animated;
    },
    get showHideTransition() {
      return props.showHideTransition;
    },
  };
  stack.push(entry);
  effect(
    () => [props.barStyle, props.hidden, props.animated, props.showHideTransition],
    () => schedule(),
  );
  onCleanup(() => {
    stack.splice(stack.indexOf(entry), 1);
    schedule();
  });
  return undefined;
}

/** Android: the status bar's height, in dp. `undefined` on iOS (use `SafeAreaView`). */
StatusBar.currentHeight = Platform.OS === "android" ? (StatusBarManagerAndroid.getConstants().HEIGHT as number | undefined) : undefined;

/** Sets the style under every mounted `<StatusBar>` (one that sets `barStyle` still wins). */
StatusBar.setBarStyle = (style: StatusBarStyle, animated = false): void => {
  defaults.barStyle = style;
  defaults.animated = animated;
  schedule();
};

/** Hides or shows the bar under every mounted `<StatusBar>`. */
StatusBar.setHidden = (hidden: boolean, animation: StatusBarAnimation = "none"): void => {
  defaults.hidden = hidden;
  defaults.animated = animation !== "none";
  defaults.transition = animation;
  schedule();
};
