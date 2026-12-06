import Platform from "react-native/Libraries/Utilities/Platform";

declare const __DEV__: boolean | undefined;

/** Root views rendered so far. */
let rootViews = 0;

/** A root view rendered (Android). */
export function countRootView(): void {
  rootViews++;
}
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
