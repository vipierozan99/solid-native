import Platform from "react-native/Libraries/Utilities/Platform";
import { devWarn } from "@vipierozan99/solid-native-renderer";


/** Root views rendered so far. */
let rootViews = 0;

/** A root view rendered (Android). */
export function countRootView(): void {
  rootViews++;
}

/**
 * Dev: a detector rendering with no root view ever rendered (Android) is a gesture that will
 * never recognize. Says so once, instead of every gesture silently doing nothing.
 */
export function checkRootView(): void {
  if (rootViews > 0 || Platform.OS !== "android") return;
  devWarn(
    "SN_NO_GESTURE_ROOT",
    "A gesture detector rendered, but no gesture root view has: on Android, no gesture will recognize. " +
      "The renderer puts every surface in one when it can load @vipierozan99/solid-native-gestures (is it resolvable from @vipierozan99/solid-native-renderer? " +
      "withSolidNative's Metro config resolves it from the app's node_modules). A window of your own needs a GestureHandlerRootView.",
  );
}
