import { createElement, insert, setProp, setSurfaceWrapper, type JSX } from "@vipierozan99/solid-native-renderer";
import Platform from "react-native/Libraries/Utilities/Platform";
import { InterceptingGestureDetector } from "./detector";
import { getModuleId } from "./native";
import { countRootView } from "./root-check";

const FILL = { flex: 1 };

/**
 * RNGH's root view: on Android, gestures only recognize inside one, and each native window
 * needs its own (a `Modal`'s content). The renderer puts every surface's app in one, and core's
 * `Modal` its content: apps don't use this directly unless they open windows of their own. On
 * iOS, RNGH attaches to the surface by itself: there's no root view, only the gesture host.
 */
export function GestureHandlerRootView(props: { style?: unknown; children?: JSX.Element }): JSX.Element {
  // The window's gesture host (`attachVirtualGesture`): one detector for the gestures of views
  // that have none of their own, pressable text above all.
  const host = () => InterceptingGestureDetector({ get children() { return props.children as JSX.Element; } });
  if (Platform.OS !== "android") return host();
  countRootView();
  const node = createElement("RNGestureHandlerRootView");
  setProp(node, "moduleId", getModuleId());
  setProp(node, "style", props.style ?? FILL);
  insert(node, host);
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
