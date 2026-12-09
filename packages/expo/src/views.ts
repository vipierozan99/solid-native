import { untrack } from "solid-js";
import { nativeComponent, type ViewProps } from "@vipierozan99/solid-native-core";
import type { HostNode, JSX } from "@vipierozan99/solid-native-renderer";
import { devWarn } from "@vipierozan99/solid-native-renderer";

declare const require: (id: string) => any;

interface ExpoGlobal {
  __expo_app_identifier__?: string;
  getViewConfig(moduleName: string, viewName?: string): { validAttributes: Record<string, unknown>; directEventTypes: Record<string, { registrationName: string }> } | null;
  SharedObject?: abstract new (...args: never[]) => { __expo_shared_object_id__?: number };
}

/**
 * The handle a native view's `ref` gets: the host node, and the view functions its module
 * declares (`AsyncFunction`s in its `View` definition), bound to the view. Expo's native side
 * finds the view from `nativeTag`, the same tag React's ref would carry.
 */
export type ExpoViewHandle<Functions extends object = {}> = Functions & {
  node: HostNode;
  nativeTag: number;
};

/**
 * A Solid component for an Expo module's native view: what `requireNativeView` (or the older
 * `requireNativeViewManager`) from `expo-modules-core` gives a React app. `moduleName` and
 * `viewName` are the module's `Name` and the view's name in its definition (the view's class
 * name when it doesn't give one; leave it out for a module's only, unnamed view).
 *
 * Props and events are the view's own, as its module declares them; the module's React
 * component may also convert props in JS (sources, colors, defaults), which an app using this
 * does itself. A `SharedObject` prop is sent by its id, as Expo's adapter does. Colors can be
 * sent as strings: Expo converts them natively.
 *
 * ```tsx
 * const LinearGradient = requireNativeView<{ colors: number[] }>("ExpoLinearGradient");
 * const Image = requireNativeView<{ source: { uri: string }[]; onLoad?: (e) => void }, { startAnimating(): Promise<void> }>("ExpoImage");
 * <Image ref={(image) => image.startAnimating()} … />
 * ```
 */
export function requireNativeView<P extends object = {}, Functions extends object = {}>(
  moduleName: string,
  viewName?: string,
): (props: P & Omit<ViewProps, "ref"> & { ref?: ExpoViewHandle<Functions> | ((handle: ExpoViewHandle<Functions>) => void) }) => JSX.Element {
  const expo = (globalThis as { expo?: ExpoGlobal }).expo;
  if (!expo) throw new Error("requireNativeView: Expo's native modules aren't installed (expo-modules-core).");
  const app = expo.__expo_app_identifier__;
  const name = `ViewManagerAdapter_${moduleName}${viewName ? `_${viewName}` : ""}${app ? `_${app}` : ""}`;
  const config = expo.getViewConfig(moduleName, viewName);
  if (!config) devWarn("SN_NO_NATIVE_VIEW", `requireNativeView: no view ${viewName ?? "(default)"} in module ${moduleName}.`, { key: name, subject: null });
  const directEvents: Record<string, string> = {};
  for (const [type, { registrationName }] of Object.entries(config?.directEventTypes ?? {})) directEvents[type] = registrationName;
  const SharedObject = expo.SharedObject;
  const Component = nativeComponent<P>(name, {
    directEvents,
    process: SharedObject ? (_key, value) => (value instanceof SharedObject ? (value.__expo_shared_object_id__ ?? value) : value) : undefined,
  });
  const functions = viewFunctions(moduleName, viewName);

  return (props) => {
    // Read once, untracked: `ref={handle}` is a getter the compiler made.
    const ref = untrack(() => props.ref);
    if (typeof ref !== "function") return Component(props as never);
    // The same props (getters stay getters), with a ref that gets the handle instead of the node.
    const forwarded: Record<string, unknown> = {};
    for (const key of Object.keys(props)) if (key !== "ref") Object.defineProperty(forwarded, key, Object.getOwnPropertyDescriptor(props, key)!);
    forwarded.ref = (node: HostNode) => {
      const handle = Object.create(functions) as ExpoViewHandle<Functions>;
      handle.node = node;
      handle.nativeTag = node.tag;
      ref(handle);
    };
    return Component(forwarded as never);
  };
}

/** The view's functions, as the `ViewPrototypes` entry Expo's adapter mixes into its component. */
function viewFunctions(moduleName: string, viewName?: string): object {
  try {
    const module = require("expo-modules-core").requireNativeModule(moduleName);
    return module.ViewPrototypes?.[viewName ? `${moduleName}_${viewName}` : moduleName] ?? {};
  } catch {
    return {};
  }
}
