import type { JSX } from "./jsx-runtime";
import { devOverlay } from "./dev-errors";
import { devBoundary, hot } from "./refresh";
// Ours, not solid-js's: the root component renders hot too (./refresh.ts).
import { createComponent, render } from "./renderer";

/**
 * Installs the globals bridgeless native uses to start and stop surfaces
 * (RN's `AppRegistryBinding.cpp`): `RN$AppRegistry.runApplication(appKey, { rootTag,
 * initialProps })` and `RN$stopSurface(rootTag)`.
 *
 * Overwrites rather than defers: RN's default environment setup (run before the entry
 * module) already installs its React `AppRegistry` there.
 */
export function registerApp<P extends object>(
  appKey: string,
  App: (props: P) => JSX.Element,
): void {
  apps.set(appKey, App as (props: object) => JSX.Element);
  const global = globalThis as Record<string, unknown>;
  global.RN$AppRegistry = appRegistry;
  global.RN$stopSurface = stopSurface;
}

const apps = new Map<string, (props: object) => JSX.Element>();
const surfaces = new Map<number, () => void>();

const appRegistry = {
  runApplication(appKey: string, params: { rootTag: number; initialProps?: object }): void {
    const App = apps.get(appKey);
    if (!App) throw new Error(`No app registered as "${appKey}". Call registerApp("${appKey}", App).`);
    stopSurface(params.rootTag);
    const props = params.initialProps ?? {};
    surfaces.set(params.rootTag, render(() => root(App, props), params.rootTag));
  },
  // TODO: re-render with new props instead of ignoring them.
  setSurfaceProps(): void {},
};

/**
 * The app; in dev (fast refresh installed), inside an error boundary that reports to the dev
 * overlay, which is drawn over it (./dev-errors.ts).
 */
function root(App: (props: object) => JSX.Element, props: object): JSX.Element {
  // The wrapper (a gesture root view) holds the overlay too: its buttons are pressables.
  const wrap = surfaceWrapper ?? loadWrapper();
  return wrap ? wrap(() => surfaceContent(App, props)) : surfaceContent(App, props);
}

function surfaceContent(App: (props: object) => JSX.Element, props: object): JSX.Element {
  const app = () => createComponent(App as never, props) as JSX.Element;
  if (!hot.enabled) return app();
  const guarded = devBoundary(app);
  // Read after the app has rendered: Metro's inline requires load @solid-native/core, which
  // registers the overlay, only when the app first uses it. An app that throws before using it
  // (on its first line, say) never loads it: load it here.
  const Overlay = devOverlay() ?? loadOverlay();
  return [guarded, Overlay ? createComponent(Overlay as never, {}) : undefined] as unknown as JSX.Element;
}

declare const require: ((id: string) => unknown) | undefined;

let surfaceWrapper: ((app: () => JSX.Element) => JSX.Element) | undefined;

/**
 * Sets what every surface's app renders inside: `@solid-native/gestures` sets RNGH's root view
 * (docs/gestures.md, decision 4).
 */
export function setSurfaceWrapper(wrapper: (app: () => JSX.Element) => JSX.Element): void {
  surfaceWrapper = wrapper;
}

/**
 * Loads @solid-native/gestures, which sets the wrapper, before the first surface renders:
 * Metro's inline requires would otherwise load it only when the app first makes a gesture,
 * inside the root view it needed. Optional: an app without it has no wrapper.
 */
function loadWrapper(): ((app: () => JSX.Element) => JSX.Element) | undefined {
  try {
    if (typeof require === "function") require("@solid-native/gestures");
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return surfaceWrapper;
}

/** Loads core, which registers its DevOverlay. Optional: an app without core has no overlay. */
function loadOverlay(): (() => JSX.Element) | undefined {
  try {
    // Metro's allowOptionalDependencies (on in RN's config): a require in a try may be missing.
    if (typeof require === "function") require("@solid-native/core");
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return devOverlay();
}

/** An optional package that isn't installed (Metro's stub for it, or Node's error), not one that threw. */
function missing(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return code === "MODULE_NOT_FOUND" || (typeof message === "string" && message.startsWith("Cannot find module"));
}

function stopSurface(rootTag: number): void {
  surfaces.get(rootTag)?.();
  surfaces.delete(rootTag);
}
