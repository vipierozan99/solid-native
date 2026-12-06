import { createElement, insert, setProp, setSurfaceWrapper, type JSX } from "@solid-native/renderer";
import Platform from "react-native/Libraries/Utilities/Platform";
import { getModuleId } from "./native";

const FILL = { flex: 1 };

/**
 * RNGH's root view: on Android, gestures only recognize inside one, and each native window
 * needs its own (a `Modal`'s content). The renderer puts every surface's app in one, and core's
 * `Modal` its content: apps don't use this directly unless they open windows of their own. On
 * iOS, RNGH attaches to the surface by itself: this renders its children as they are.
 */
export function GestureHandlerRootView(props: { style?: unknown; children?: JSX.Element }): JSX.Element {
  if (Platform.OS !== "android") return props.children as JSX.Element;
  const node = createElement("RNGestureHandlerRootView");
  setProp(node, "moduleId", getModuleId());
  setProp(node, "style", props.style ?? FILL);
  insert(node, () => props.children);
  return node as unknown as JSX.Element;
}

// Every surface's app goes in a root view (docs/gestures.md, decision 4).
setSurfaceWrapper((app) => GestureHandlerRootView({ get children() { return app(); } }));
