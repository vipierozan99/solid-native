/**
 * Codegen spec for SolidView: a View whose layout transition config is a typed prop. Read only by
 * React Native's codegen, which makes its C++ props, shadow node and component descriptor
 * (autolinking registers it); the renderer creates it by name (`createNode("SolidView")`), so the
 * bundle stays free of React Native's JS.
 *
 * Why a component and not plain View props (docs/transitions.md, decision 25): a View drops props
 * it doesn't know, except on Android, which keeps the latest update's raw props. Those go when
 * something else clones the props (the AnimationBackend's commit hook) and aren't there when a
 * deleted view is created again. Typed props survive every clone, on both platforms.
 */
import type { HostComponent, ViewProps } from "react-native";
import type { UnsafeMixed } from "react-native/Libraries/Types/CodegenTypes";
import codegenNativeComponent from "react-native/Libraries/Utilities/codegenNativeComponent";

export interface NativeProps extends ViewProps {
  /** The layout transition's config (src/transitions.ts, `LayoutTransitionConfig`), or null. */
  solidLayoutTransition?: UnsafeMixed;
  /** Where a shared transition starts: `{x, y, width, height, config, n}`, a new `n` each start. */
  solidSharedFrom?: UnsafeMixed;
}

export default codegenNativeComponent<NativeProps>("SolidView") as HostComponent<NativeProps>;
