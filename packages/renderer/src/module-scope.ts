import { getOwner, onCleanup, runWithOwner } from "solid-js";
import { devWarn } from "./diagnostics";

declare const __DEV__: boolean | undefined;

/**
 * Module scope, outside any owner (docs/dx.md, "Owners").
 *
 * Metro's inline requires load a module the first time one of its exports is used, often while
 * a component renders. Its top-level code then ran under that component's owner: a module-level
 * `createMemo` or UI value was disposed when that component went away. @vipierozan99/solid-native-metro-config
 * wraps each module's factory to run through the function this installs, which runs it with no
 * owner and no tracking, as an ES module evaluated before the app would be.
 */
let depth = 0;

/** Whether a module's top-level code is running: what it creates is meant to live with the app. */
export function evaluatingModule(): boolean {
  return depth > 0;
}


/**
 * Runs `cleanup` with the current owner: the one policy for what has no other way to stop (UI
 * values and watchers, gesture handlers). Made with no owner, it's kept until the app exits:
 * right at a module's top level (the app's own globals), a leak anywhere else (after an
 * `await`, in a handler or a timer). Dev warns once per `kind` for those, with `warning`.
 */
export function cleanupWithOwner(cleanup: () => void, kind: string, warning: () => string): void {
  if (getOwner()) {
    onCleanup(cleanup);
    return;
  }
  if (evaluatingModule() || typeof __DEV__ === "undefined" || !__DEV__) return;
  devWarn("SN_NO_OWNER", `${warning()} At a module's top level it's fine: it lives with the app.`, { key: kind, subject: null });
}

export function installModuleScope(): void {
  // Solid's function, held now. With inline requires, `runWithOwner` would load Solid on the
  // runner's first call, through the runner, which would read it from the half-loaded module.
  const unowned = runWithOwner;
  (globalThis as { __solidNativeRunModule?: <T>(run: () => T) => T }).__solidNativeRunModule = (run) => {
    depth++;
    try {
      return unowned(null, run);
    } finally {
      depth--;
    }
  };
}
