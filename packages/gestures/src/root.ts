import { createElement, insert, setProp, setSurfaceWrapper, type JSX } from "@solid-native/renderer";
import Platform from "react-native/Libraries/Utilities/Platform";
import { getModuleId } from "./native";

const FILL = { flex: 1 };

declare const __DEV__: boolean | undefined;

/** Root views rendered so far. */
let rootViews = 0;
let warned = false;

/**
 * Dev: a detector rendering with no root view ever rendered (Android) is a gesture that will
 * never recognize. Says so once, instead of every gesture silently doing nothing.
 */
export function checkRootView(): void {
  if (warned || rootViews > 0 || Platform.OS !== "android" || typeof __DEV__ === "undefined" || !__DEV__) return;
  warned = true;
  console.warn(
    "@solid-native/gestures: a gesture detector rendered, but no gesture root view has: on Android, no gesture will recognize. " +
      "The renderer puts every surface in one when it can load @solid-native/gestures (is it resolvable from @solid-native/renderer? " +
      "withSolidNative's Metro config resolves it from the app's node_modules). A window of your own needs a GestureHandlerRootView.",
  );
}

/**
 * RNGH's root view: on Android, gestures only recognize inside one, and each native window
 * needs its own (a `Modal`'s content). The renderer puts every surface's app in one, and core's
 * `Modal` its content: apps don't use this directly unless they open windows of their own. On
 * iOS, RNGH attaches to the surface by itself: this renders its children as they are.
 */
export function GestureHandlerRootView(props: { style?: unknown; children?: JSX.Element }): JSX.Element {
  if (Platform.OS !== "android") return props.children as JSX.Element;
  rootViews++;
  const node = createElement("RNGestureHandlerRootView");
  setProp(node, "moduleId", getModuleId());
  setProp(node, "style", props.style ?? FILL);
  insert(node, () => props.children);
  return node as unknown as JSX.Element;
}

/**
 * Puts every surface's app in a root view (docs/gestures.md, decision 4). Called by the
 * package's index, not at this module's top level: with Metro's inline requires, the index's
 * re-exports load this module only when one of them is first read.
 */
export function installRootView(): void {
  setSurfaceWrapper((app) => GestureHandlerRootView({ get children() { return app(); } }));
}
