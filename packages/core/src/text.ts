import { createContext, createMemo, createSignal, onCleanup, untrack, useContext } from "solid-js";
import { InterceptingGestureDetector, type VirtualChild } from "@solid-native/gestures";
import { createComponent, createElement, type GestureResponderEvent, type JSX } from "@solid-native/renderer";
import { forward } from "./forward";
import { applyProps, type ViewProps } from "./index";
import { createPress, PressScopeContext } from "./press";

export interface TextProps extends ViewProps {
  numberOfLines?: number;
  /** A press on the text, or on this span of it (a nested `<Text>`). */
  onPress?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  onPressIn?: (event: GestureResponderEvent) => void;
  onPressOut?: (event: GestureResponderEvent) => void;
  /** Ignores presses. */
  disabled?: boolean;
}

interface Spans {
  add(span: VirtualChild): void;
  remove(span: VirtualChild): void;
}

/** The outermost `<Text>`'s: where nested pressable spans register their gestures. */
const SpansContext = createContext<Spans | null>(null);

const PRESS_KEYS = new Set(["onPress", "onLongPress", "onPressIn", "onPressOut", "disabled"]);

/**
 * Nested `<Text>` must be `RCTVirtualText` (a span inside the outer paragraph), like RN's
 * `TextAncestorContext`. The host tree decides that when the node is inserted under a text
 * container (`insertNode` in @solid-native/renderer). Raw strings are only legal under either.
 *
 * Presses are gestures (docs/gestures.md). The outer text's press is a gesture on its view; a
 * nested span has no view of its own, so its gesture is a virtual child of a detector around
 * the outer text, which RNGH hit-tests natively. The detector is only there while the text or
 * one of its spans is pressable.
 */
export function Text(props: TextProps): JSX.Element {
  const node = createElement("RCTText");
  const parent = useContext(SpansContext);
  const pressable = ["onPress", "onLongPress", "onPressIn", "onPressOut"].some((key) => key in props);
  const press = pressable
    ? createPress(() => node, {
        // A span has no frame of its own to measure for the press rect.
        measure: !parent,
        get disabled() {
          return props.disabled;
        },
        get onPress() {
          return props.onPress;
        },
        get onLongPress() {
          return props.onLongPress;
        },
        get onPressIn() {
          return props.onPressIn;
        },
        get onPressOut() {
          return props.onPressOut;
        },
      })
    : undefined;
  const gesture = press?.gesture;

  if (parent) {
    applyProps(node, (pressable ? forward(props, PRESS_KEYS) : props) as ViewProps);
    if (gesture) {
      const span: VirtualChild = { viewTag: node.tag, gesture };
      parent.add(span);
      onCleanup(() => parent.remove(span));
    }
    return node as unknown as JSX.Element;
  }

  // A plain string can't hold spans: no context to provide (most text in a list row).
  const children = Object.getOwnPropertyDescriptor(props, "children");
  if (!gesture && children && !children.get && typeof children.value !== "object" && typeof children.value !== "function") {
    applyProps(node, props);
    return node as unknown as JSX.Element;
  }

  const [spans, setSpans] = createSignal<readonly VirtualChild[]>([], { equals: false, ownedWrite: true });
  const context: Spans = {
    add: (span) => setSpans((list) => [...list, span]),
    remove: (span) => setSpans((list) => list.filter((entry) => entry !== span)),
  };
  applyProps(
    node,
    forward(props, PRESS_KEYS, {
      get children() {
        return createComponent(SpansContext as never, {
          value: context,
          get children() {
            return press ? createComponent(PressScopeContext as never, { value: press.scope, get children() { return props.children; } }) : props.children;
          },
        });
      },
    }) as ViewProps,
  );
  const intercepting = createMemo(() => gesture !== undefined || spans().length > 0);
  return createMemo(() =>
    intercepting()
      ? untrack(() =>
          InterceptingGestureDetector({
            gesture,
            get virtualChildren() {
              return spans();
            },
            children: node as unknown as JSX.Element,
          }),
        )
      : node,
  ) as unknown as JSX.Element;
}
