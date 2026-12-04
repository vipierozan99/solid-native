import { createComponent, createContext, omit, useContext } from "solid-js";
import { createElement, insert, spread, type JSX, type NativeSyntheticEvent } from "@solid-native/renderer";

export type { NativeSyntheticEvent } from "@solid-native/renderer";

// TODO: typed style objects; M1 passes styles through to Fabric's prop parsers.
export type Style = Record<string, unknown> | false | null | undefined | Style[];

export interface ViewProps {
  style?: Style;
  testID?: string;
  children?: JSX.Element;
  onLayout?: (event: NativeSyntheticEvent) => void;
  onTouchStart?: (event: NativeSyntheticEvent) => void;
  onTouchMove?: (event: NativeSyntheticEvent) => void;
  onTouchEnd?: (event: NativeSyntheticEvent) => void;
  onTouchCancel?: (event: NativeSyntheticEvent) => void;
  [prop: string]: unknown;
}

export function View(props: ViewProps): JSX.Element {
  const node = createElement("RCTView");
  spread(node, props);
  return node;
}

export interface TextProps extends ViewProps {
  numberOfLines?: number;
}

/**
 * Nested `<Text>` must be `RCTVirtualText` (a span inside the outer paragraph), like RN's
 * `TextAncestorContext`. Raw strings are only legal under either of them.
 */
export function Text(props: TextProps): JSX.Element {
  const nested = useContext(TextAncestor);
  const node = createElement(nested ? "RCTVirtualText" : "RCTText");
  spread(node, omit(props, "children"), true);
  insert(
    node,
    createComponent(TextAncestor, {
      value: true,
      get children() {
        return props.children;
      },
    }),
  );
  return node;
}

const TextAncestor = createContext(false);

export { Pressable, type PressableProps, type PressableState } from "./pressable";
export { Pressability, type PressabilityConfig, type Rect, type RectOrSize } from "./pressability";
