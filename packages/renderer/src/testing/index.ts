export { FakeFabric, FakeNode, type JSONNode } from "./fake-fabric";

/** Resolves after every queued microtask (Solid's flush, then our commit) has run. */
export function nextCommit(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
