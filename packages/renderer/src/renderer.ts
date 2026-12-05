import { createRenderer } from "./vendor/universal";
import type { JSX } from "./jsx-runtime";
import { installEventHandler } from "./events";
import { createRoot, hostOps, releaseRoot, type HostNode } from "./host";
import { hot, refreshFamily, renderHot } from "./refresh";

const renderer = createRenderer<HostNode>(hostOps);

export const {
  effect,
  memo,
  createElement,
  createTextNode,
  insertNode,
  insert,
  spread,
  setProp,
  mergeProps,
  applyRef,
  ref,
  render: renderInto,
} = renderer;

/** Solid's `createComponent`; with fast refresh on (./refresh.ts), a component Metro registered renders hot. */
export const createComponent: typeof renderer.createComponent = (Comp, props) => {
  if (hot.enabled) {
    const family = refreshFamily(Comp);
    if (family) return renderHot(family, props as object, renderer.createComponent as never) as never;
  }
  return renderer.createComponent(Comp, props);
};

/** Renders `app` into the Fabric surface `rootTag`; returns a disposer that clears the surface. */
export function render(app: () => JSX.Element, rootTag: number): () => void {
  installEventHandler();
  const root = createRoot(rootTag);
  let dispose: () => void;
  try {
    dispose = renderInto(app as () => HostNode, root);
  } catch (error) {
    releaseRoot(root);
    throw error;
  }
  return () => {
    dispose();
    releaseRoot(root);
  };
}
