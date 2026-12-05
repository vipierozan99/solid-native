import type { JSX } from "./jsx-runtime";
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
    surfaces.set(params.rootTag, render(() => createComponent(App as never, props) as JSX.Element, params.rootTag));
  },
  // TODO: re-render with new props instead of ignoring them.
  setSurfaceProps(): void {},
};

function stopSurface(rootTag: number): void {
  surfaces.get(rootTag)?.();
  surfaces.delete(rootTag);
}
