import { createElement, type JSX } from "@solid-native/renderer";
import { applyProps, type ViewProps } from "./index";

/**
 * RN's `SafeAreaView` (`RCTSafeAreaView`): pads its content by the system bars and display
 * cutout, on Android (where apps draw edge to edge) as on iOS. Native measures the insets and
 * applies them as padding to its layout; the view's own `padding` is replaced on the edges that
 * have an inset.
 */
export function SafeAreaView(props: ViewProps): JSX.Element {
  const node = createElement("RCTSafeAreaView");
  applyProps(node, props);
  return node;
}
