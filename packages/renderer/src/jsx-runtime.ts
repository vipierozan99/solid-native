// JSX types for `jsxImportSource: "@vipierozan99/solid-native-renderer"`. Types only: JSX is compiled by
// @solidjs/babel-plugin, so there's no runtime here. Solid 2 leaves JSX types to renderers.
import type { Element as SolidElement } from "solid-js";
import type { HostNode } from "./host";

export namespace JSX {
  export type Element = SolidElement | HostNode | ArrayElement;
  export interface ArrayElement extends Array<Element> {}

  export interface ElementChildrenAttribute {
    children: {};
  }

  // Host components are exposed as components (`View`, `Text`), not intrinsic tags.
  export interface IntrinsicElements {}
}
