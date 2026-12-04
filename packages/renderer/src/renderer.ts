import { createRenderer } from "./vendor/universal";
import type { JSX } from "./jsx-runtime";
import { installEventHandler } from "./events";
import { createRoot, hostOps, releaseRoot, type HostNode } from "./host";

export const {
  effect,
  memo,
  createComponent,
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
} = createRenderer<HostNode>(hostOps);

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
