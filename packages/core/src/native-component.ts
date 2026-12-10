import { createElement, registerEventTypes, registerViewProps, type HostNode, type JSX, type PhasedEventType } from "@vipierozan99/solid-native-renderer";
import { applyProps, type ViewProps } from "./index";

/** What JS needs to know about a native component beyond its name: its RN view config, in short. */
export interface NativeComponentConfig {
  /** Props (not style keys) that take a color: they get `processColor`, like `processed` in a view config. */
  colors?: readonly string[];
  /**
   * Events that bubble, by native type: `{ topChange: "Change" }` handles `onChange` and
   * `onChangeCapture`. Every other event is direct: native's `topFoo` calls the `onFoo` prop.
   */
  bubblingEvents?: Record<string, string>;
  /**
   * Events whose handler isn't `on` + the type without `top`, by native type: the
   * `directEventTypes` of a view config whose `registrationName` differs.
   */
  directEvents?: Record<string, string>;
  /** Converts a prop's value before it goes to native (`process` in a view config). */
  process?: (key: string, value: unknown) => unknown;
}

/**
 * A Solid component for a native component that the app links (a Fabric component by its
 * registered name, as `codegenNativeComponent` or `requireNativeComponent` would name it).
 * Props go to native as they are, besides `style` (flattened), colors, functions (handlers:
 * native sees `true`) and `ref`, which gets the host node: `node.dispatchCommand(name, args)`
 * sends a command and `node.measure` reads layout.
 *
 * ```tsx
 * const Blur = nativeComponent<{ blurAmount?: number; overlayColor?: string }>("BlurView", { colors: ["overlayColor"] });
 * <Blur blurAmount={10} overlayColor="#0003" style={{ flex: 1 }} />
 * ```
 */
// Untyped (no P), a native view takes any prop: its props are the library's, not RN's View's.
export function nativeComponent<P extends object = { [prop: string]: unknown }>(
  viewName: string,
  config: NativeComponentConfig = {},
): (props: P & ViewProps & { ref?: HostNode | ((node: HostNode) => void) }) => JSX.Element {
  if (config.colors?.length || config.process) registerViewProps(viewName, { colors: config.colors, process: config.process });
  if (config.directEvents) registerEventTypes({ direct: config.directEvents });
  if (config.bubblingEvents) {
    const bubbling: Record<string, PhasedEventType> = {};
    for (const [type, name] of Object.entries(config.bubblingEvents)) bubbling[type] = { bubbled: `on${name}`, captured: `on${name}Capture` };
    registerEventTypes({ bubbling });
  }
  return (props) => {
    const node = createElement(viewName);
    applyProps(node, props as ViewProps);
    return node;
  };
}
