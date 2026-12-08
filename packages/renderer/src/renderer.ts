import { createRenderer } from "./vendor/universal";
import type { JSX } from "./jsx-runtime";
import { installEventHandler } from "./events";
import { createRoot, hostOps, releaseRoot, type HostNode } from "./host";
import { hot, refreshFamily, renderHot } from "./refresh";
import { surfaceWrapperOf } from "./wrapper";

const renderer = createRenderer<HostNode>(hostOps);

// What compiled JSX calls (`moduleName` of `@solidjs/babel-plugin`), not app API.
/** @internal */
export const effect = renderer.effect;
/** @internal */
export const memo = renderer.memo;
/** @internal */
export const createElement = renderer.createElement;
/** @internal */
export const createTextNode = renderer.createTextNode;
/** @internal */
export const insertNode = renderer.insertNode;
/** @internal */
export const insert = renderer.insert;
/** @internal */
export const spread = renderer.spread;
/** @internal */
export const setProp = renderer.setProp;
/** @internal */
export const mergeProps = renderer.mergeProps;
/** @internal */
export const applyRef = renderer.applyRef;
/** @internal */
export const ref = renderer.ref;
/** @internal */
export const renderInto = renderer.render;

// Solid's, which `renderer.createComponent` is: in dev it takes the tag and the source location
// too, and names the component's owner with them.
const solidCreateComponent = renderer.createComponent as <T>(Comp: (props: T) => HostNode, props: T, name?: string, loc?: string) => HostNode;

/**
 * @internal Solid's `createComponent`; with fast refresh on (./refresh.ts), a component Metro
 * registered renders hot. In dev, compiled JSX passes the tag as written and its location
 * (`@vipierozan99/solid-native-babel-preset`'s source-names.cjs), which diagnostics print (docs/diagnostics.md).
 */
export const createComponent = <T>(Comp: (props: T) => HostNode, props: T, name?: string, loc?: string): HostNode => {
  if (hot.enabled) {
    const family = refreshFamily(Comp);
    if (family) return renderHot(family, props as object, (C, p) => solidCreateComponent(C as never, p, name, loc)) as never;
  }
  return solidCreateComponent(Comp, props, name, loc);
};

/** Renders `app` into the Fabric surface `rootTag`; returns a disposer that clears the surface. */
export function render(app: () => JSX.Element, rootTag: number): () => void {
  installEventHandler();
  const root = createRoot(rootTag);
  let dispose: () => void;
  try {
    // Every surface in the wrapper (a gesture root view), the dev overlay included.
    const wrap = surfaceWrapperOf();
    dispose = renderInto((wrap ? () => wrap(app) : app) as () => HostNode, root);
  } catch (error) {
    releaseRoot(root);
    throw error;
  }
  return () => {
    dispose();
    releaseRoot(root);
  };
}
