import type { JSX } from "./jsx-runtime";

declare const require: ((id: string) => unknown) | undefined;

let surfaceWrapper: ((app: () => JSX.Element) => JSX.Element) | undefined;
let loaded = false;

/**
 * Sets what every surface renders inside (`render`, so `registerApp`'s surfaces and tests'
 * alike): `@vipierozan99/solid-native-gestures` sets RNGH's root view and its gesture host
 * (docs/gestures.md, decision 4).
 */
export function setSurfaceWrapper(wrapper: (app: () => JSX.Element) => JSX.Element): void {
  surfaceWrapper = wrapper;
}

/**
 * The wrapper, after loading @vipierozan99/solid-native-gestures, which sets it, before the first surface
 * renders: Metro's inline requires would otherwise load it only when the app first makes a
 * gesture, inside the root view it needed. Optional: an app without it has no wrapper.
 */
export function surfaceWrapperOf(): ((app: () => JSX.Element) => JSX.Element) | undefined {
  if (!surfaceWrapper && !loaded) {
    loaded = true;
    try {
      if (typeof require === "function") require("@vipierozan99/solid-native-gestures");
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  return surfaceWrapper;
}

/** An optional package that isn't installed (Metro's stub for it, or Node's error), not one that threw. */
export function missing(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return code === "MODULE_NOT_FOUND" || (typeof message === "string" && message.startsWith("Cannot find module"));
}
